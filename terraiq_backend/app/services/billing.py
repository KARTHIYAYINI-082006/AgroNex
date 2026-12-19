from datetime import date
from decimal import Decimal

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.models import (
    Booking,
    Farmer,
    Field,
    Invoice,
    InvoiceItem,
    JobLog,
    Payment,
    PaymentPromise,
    Service,
    Tool,
    ToolCheckout,
    User,
)
from app.services import messaging
from app.services.calc import IST, money, now_utc, today_ist
from app.services.common import audit


async def unbilled(db: AsyncSession, farmer_id: int) -> tuple[list[tuple[JobLog, Booking]], list[ToolCheckout]]:
    jobs = (await db.execute(select(JobLog, Booking).join(Booking, Booking.id == JobLog.booking_id).where(
        Booking.farmer_id == farmer_id, JobLog.status == "confirmed", JobLog.invoice_id.is_(None))
        .order_by(JobLog.started_at))).all()
    tools = (await db.execute(select(ToolCheckout).where(
        ToolCheckout.farmer_id == farmer_id, ToolCheckout.returned_at.is_not(None), ToolCheckout.invoice_id.is_(None))
        .order_by(ToolCheckout.returned_at))).scalars().all()
    return [(j, b) for j, b in jobs], list(tools)


async def next_number(db: AsyncSession, year: int) -> str:
    await db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": 7_000_000 + year})
    prefix = f"TIQ-{year}-"
    last = (await db.execute(select(func.max(Invoice.number)).where(Invoice.number.like(f"{prefix}%")))).scalar_one_or_none()
    n = int(last.rsplit("-", 1)[1]) + 1 if last else 1
    return f"{prefix}{n:05d}"


async def create_invoice(db: AsyncSession, farmer_id: int, actor: User, job_ids: list[int] | None = None,
                         checkout_ids: list[int] | None = None) -> Invoice:
    farmer = await db.get(Farmer, farmer_id)
    if farmer is None:
        raise AppError("not_found", 404)
    jobs, tools = await unbilled(db, farmer_id)
    if job_ids is not None:
        jobs = [(j, b) for j, b in jobs if j.id in job_ids]
    if checkout_ids is not None:
        tools = [t for t in tools if t.id in checkout_ids]
    if not jobs and not tools:
        raise AppError("nothing_to_bill", 409)
    today = today_ist()
    inv = Invoice(number=await next_number(db, today.year), farmer_id=farmer_id, issue_date=today, created_by=actor.id,
                  notes="Agricultural machinery hire – GST exempt")
    db.add(inv)
    await db.flush()
    services = {s.id: s for s in (await db.execute(select(Service))).scalars().all()}
    items: list[InvoiceItem] = []
    for j, b in jobs:
        s = services[b.service_id]
        fl = await db.get(Field, b.field_id)
        gross = money(Decimal(j.billable_qty) * b.rate)
        crop = f" ({b.crop})" if b.crop else ""
        items.append(InvoiceItem(invoice_id=inv.id, line_type="job", job_log_id=j.id, machine_id=b.machine_id,
                                 service_date=j.started_at.astimezone(IST).date(), description=f"{s.name_en}{crop}",
                                 field_name=fl.name, qty=j.billable_qty, unit=s.unit, rate=b.rate,
                                 stuck_minutes=j.stuck_minutes, discount_pct=b.discount_pct,
                                 discount_amount=money(gross - j.amount), amount=j.amount))
        j.invoice_id = inv.id
    for co in tools:
        tool = await db.get(Tool, co.tool_id)
        d = co.returned_at.astimezone(IST).date()
        name = f"{tool.type.replace('_', ' ').title()} {tool.code}"
        items.append(InvoiceItem(invoice_id=inv.id, line_type="tool_rent", tool_checkout_id=co.id, service_date=d,
                                 description=f"{name} rent", qty=co.planned_days, unit="day", rate=co.rate_per_day,
                                 amount=co.rent_amount))
        if co.late_days > 0:
            items.append(InvoiceItem(invoice_id=inv.id, line_type="tool_late", tool_checkout_id=co.id, service_date=d,
                                     description=f"{name} late return", qty=co.late_days, unit="day",
                                     rate=co.late_fee_per_day, amount=co.late_amount))
        if co.excess_damage > 0:
            items.append(InvoiceItem(invoice_id=inv.id, line_type="tool_damage", tool_checkout_id=co.id, service_date=d,
                                     description=f"{name} damage beyond Rs {co.deposit} deposit", qty=1, unit="day",
                                     rate=co.excess_damage, amount=co.excess_damage))
        co.invoice_id = inv.id
    db.add_all(items)
    inv.subtotal = money(sum((i.amount + (i.discount_amount or 0) for i in items), Decimal(0)))
    inv.discount_total = money(sum((i.discount_amount or 0 for i in items), Decimal(0)))
    inv.gst_amount = Decimal(0)  # machine hire for farming carries no GST
    inv.total = money(sum((i.amount for i in items), Decimal(0)))
    inv.status = "unpaid" if inv.total > 0 else "paid"
    await db.flush()
    await audit(db, actor.id, "invoice.create", "invoice", inv.id, data={"number": inv.number, "total": str(inv.total)})
    await messaging.queue_sms(db, farmer, "bill_generated", {"number": inv.number, "amount": f"{inv.total}",
                                                             "link": messaging.status_link(farmer.status_token)},
                              "invoice", inv.id)
    if farmer.email:
        await messaging.queue_email(db, farmer.email, f"Bill {inv.number}", f"<p>Your bill {inv.number}: Rs {inv.total}.</p>"
                                    f"<p><a href='{messaging.status_link(farmer.status_token)}'>View bill</a></p>",
                                    "bill_generated", farmer_id=farmer.id, entity_type="invoice", entity_id=inv.id)
    return inv


def balance(inv: Invoice) -> Decimal:
    return money(inv.total - inv.amount_paid)


async def add_payment(db: AsyncSession, inv: Invoice, amount: Decimal, method: str, reference: str | None,
                      actor: User) -> Payment:
    if inv.status == "void":
        raise AppError("invalid_state", 409)
    amount = money(amount)
    if amount <= 0 or amount > balance(inv):
        raise AppError("overpayment", 422, details={"balance": str(balance(inv))})
    p = Payment(invoice_id=inv.id, farmer_id=inv.farmer_id, amount=amount, method=method, reference=reference,
                paid_at=now_utc(), received_by=actor.id)
    db.add(p)
    inv.amount_paid = money(inv.amount_paid + amount)
    inv.status = "paid" if balance(inv) == 0 else "partial"
    if inv.status == "paid":
        for pr in (await db.execute(select(PaymentPromise).where(PaymentPromise.invoice_id == inv.id,
                                                                 PaymentPromise.status == "open"))).scalars().all():
            pr.status = "kept"
    await db.flush()
    await audit(db, actor.id, "payment.add", "invoice", inv.id,
                data={"amount": str(amount), "method": method, "reference": reference})
    farmer = await db.get(Farmer, inv.farmer_id)
    total_due = await farmer_balance(db, farmer.id)
    await messaging.queue_sms(db, farmer, "payment_received", {"amount": f"{amount}", "balance": f"{total_due}"},
                              "payment", p.id)
    return p


async def farmer_balance(db: AsyncSession, farmer_id: int) -> Decimal:
    v = (await db.execute(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0)).where(
        Invoice.farmer_id == farmer_id, Invoice.status.in_(("unpaid", "partial"))))).scalar_one()
    return money(v)


async def send_dues_reminders(db: AsyncSession, today: date, every_days: int) -> int:
    """One reminder SMS per farmer with dues, every N days until paid; skipped while a 'pay after mandi' promise is ahead."""
    rows = (await db.execute(select(Invoice).where(Invoice.status.in_(("unpaid", "partial"))))).scalars().all()
    by: dict[int, list[Invoice]] = {}
    for inv in rows:
        by.setdefault(inv.farmer_id, []).append(inv)
    sent = 0
    for fid, invs in by.items():
        promise = (await db.execute(select(PaymentPromise).where(PaymentPromise.farmer_id == fid, PaymentPromise.status == "open",
                                                                 PaymentPromise.promised_date > today))).first()
        if promise:
            continue
        last = max((i.last_reminder_on for i in invs if i.last_reminder_on), default=None)
        if last and (today - last).days < every_days:
            continue
        farmer = await db.get(Farmer, fid)
        due = money(sum((i.total - i.amount_paid for i in invs), Decimal(0)))
        if due <= 0 or not farmer.phone:
            continue
        await messaging.queue_sms(db, farmer, "dues_reminder", {"amount": f"{due}", "link": messaging.status_link(farmer.status_token)},
                                  "farmer", farmer.id)
        for i in invs:
            i.last_reminder_on = today
        sent += 1
    return sent
