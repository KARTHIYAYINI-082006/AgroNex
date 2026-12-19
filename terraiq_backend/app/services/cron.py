"""Daily housekeeping: reminders, overdue tools, broken promises, service/stock/EMI alerts, owner summary.
Idempotent per IST day through the cron_runs table (unique run_date)."""
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.models import (
    BookingRequest,
    CronRun,
    Farmer,
    Invoice,
    JobLog,
    Loan,
    LoanEmi,
    Machine,
    Payment,
    PaymentPromise,
    SparePart,
    Tool,
    ToolCheckout,
)
from app.services import messaging
from app.services.billing import send_dues_reminders
from app.services.calc import IST, money, now_utc, service_status
from app.services.common import get_setting


async def claim_day(db: AsyncSession, day: date) -> CronRun | None:
    """Returns a CronRun row to work on, or None if today's run already finished."""
    await db.execute(insert(CronRun).values(run_date=day, status="running").on_conflict_do_nothing(index_elements=["run_date"]))
    run = (await db.execute(select(CronRun).where(CronRun.run_date == day).with_for_update())).scalar_one()
    if run.status == "done":
        return None
    if run.status == "running" and run.summary is not None and run.summary.get("_started"):
        started = datetime.fromisoformat(run.summary["_started"])
        if now_utc() - started < timedelta(minutes=10):
            raise AppError("conflict", 409, details={"cron": "already running"})
    run.status, run.summary = "running", {"_started": now_utc().isoformat()}
    await db.commit()
    return run


async def tool_overdue(db: AsyncSession, today: date) -> int:
    rows = (await db.execute(select(ToolCheckout, Tool, Farmer).join(Tool, Tool.id == ToolCheckout.tool_id)
                             .join(Farmer, Farmer.id == ToolCheckout.farmer_id)
                             .where(ToolCheckout.returned_at.is_(None), ToolCheckout.due_date < today))).all()
    n = 0
    for co, tool, farmer in rows:
        if co.last_reminder_on == today:
            continue
        await messaging.queue_sms(db, farmer, "tool_overdue", {"tool": tool.name, "days": (today - co.due_date).days,
                                                              "fee": f"{co.late_fee_per_day}"}, "tool_checkout", co.id)
        co.last_reminder_on = today
        n += 1
    return n


async def broken_promises(db: AsyncSession, today: date) -> int:
    rows = (await db.execute(select(PaymentPromise).where(PaymentPromise.status == "open",
                                                          PaymentPromise.promised_date < today))).scalars().all()
    for p in rows:
        p.status = "broken"
    return len(rows)


async def service_alerts(db: AsyncSession) -> int:
    ms = (await db.execute(select(Machine).where(Machine.status != "retired",
                                                 Machine.type.in_(("tractor", "harvester"))))).scalars().all()
    due = []
    for m in ms:
        state, since = service_status(m.engine_hours, m.last_service_engine_hours, m.service_interval_hours)
        if state != "ok":
            due.append((m, state, since))
    if due:
        en = "; ".join(f"{m.name} ({'DUE' if s == 'due' else 'due soon'}, {since} h)" for m, s, since in due)
        hi = "; ".join(f"{m.name} ({'सर्विस बाकी' if s == 'due' else 'जल्द सर्विस'}, {since} घंटे)" for m, s, since in due)
        await messaging.notify_users(db, ("owner", "mechanic"), "service_due", f"Service due: {len(due)} machine(s)",
                                     f"Service due: {en}", f"सर्विस: {hi}", email=False)
    return len(due)


async def stock_alerts(db: AsyncSession) -> int:
    low = (await db.execute(select(SparePart).where(SparePart.qty < SparePart.min_qty))).scalars().all()
    if low:
        en = ", ".join(f"{p.name} {p.qty}/{p.min_qty}" for p in low)
        await messaging.notify_users(db, ("owner", "mechanic"), "low_stock", f"Low stock: {len(low)} part(s)",
                                     f"Low stock: {en}", f"कम स्टॉक: {en}", email=False)
    return len(low)


async def emi_alerts(db: AsyncSession, today: date) -> int:
    rows = (await db.execute(select(LoanEmi, Loan).join(Loan, Loan.id == LoanEmi.loan_id).where(
        LoanEmi.status == "due", LoanEmi.due_date <= today + timedelta(days=3)))).all()
    if rows:
        en = "; ".join(f"{ln.lender} #{e.installment_no} Rs {e.amount} on {e.due_date:%d %b}" for e, ln in rows)
        hi = "; ".join(f"{ln.lender} किस्त {e.installment_no} ₹{e.amount} – {e.due_date:%d/%m}" for e, ln in rows)
        await messaging.notify_users(db, ("owner",), "emi_due", f"EMI due: {len(rows)}", f"EMI due: {en}",
                                     f"EMI बाकी: {hi}", email=False)
    return len(rows)


async def owner_summary(db: AsyncSession, today: date, done: dict) -> None:
    y = today - timedelta(days=1)
    lo = datetime.combine(y, datetime.min.time(), IST)
    hi = lo + timedelta(days=1)
    jobs, income = (await db.execute(select(func.count(JobLog.id), func.coalesce(func.sum(JobLog.amount), 0))
                                     .where(JobLog.status == "confirmed", JobLog.confirmed_at >= lo,
                                            JobLog.confirmed_at < hi))).one()
    collected = (await db.execute(select(func.coalesce(func.sum(Payment.amount), 0))
                                  .where(Payment.paid_at >= lo, Payment.paid_at < hi))).scalar_one()
    dues = (await db.execute(select(func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0))
                             .where(Invoice.status.in_(("unpaid", "partial"))))).scalar_one()
    open_req = (await db.execute(select(func.count(BookingRequest.id))
                                 .where(BookingRequest.status.in_(("new", "callback_pending"))))).scalar_one()
    rows = [("Jobs confirmed", jobs), ("Work value", f"Rs {money(Decimal(str(income)))}"),
            ("Collected", f"Rs {money(Decimal(str(collected)))}"), ("Total dues", f"Rs {money(Decimal(str(dues)))}"),
            ("Open requests", open_req), ("Dues reminders sent", done["dues_reminders"]),
            ("Overdue tools", done["tool_overdue"]), ("Machines due for service", done["service_due"])]
    html = (f"<h3>TerraIQ – summary for {y:%d %b %Y}</h3><table cellpadding='4'>"
            + "".join(f"<tr><td>{k}</td><td><b>{v}</b></td></tr>" for k, v in rows) + "</table>")
    email = await get_setting(db, "owner_email")
    await messaging.queue_email(db, email or None, f"TerraIQ daily summary {y:%d %b}", html, "daily_summary")


async def run_daily(db: AsyncSession, today: date) -> dict:
    run = await claim_day(db, today)
    if run is None:
        prev = (await db.execute(select(CronRun).where(CronRun.run_date == today))).scalar_one()
        return {"already_ran": True, "run_date": today.isoformat(), "summary": prev.summary}
    try:
        every = int(await get_setting(db, "dues_reminder_days") or 7)
        done = {"dues_reminders": await send_dues_reminders(db, today, every),
                "tool_overdue": await tool_overdue(db, today),
                "broken_promises": await broken_promises(db, today),
                "service_due": await service_alerts(db),
                "low_stock": await stock_alerts(db),
                "emis_due": await emi_alerts(db, today)}
        await owner_summary(db, today, done)
        run = await db.get(CronRun, run.id)
        run.status, run.summary, run.finished_at = "done", done, now_utc()
        await db.commit()
        return {"already_ran": False, "run_date": today.isoformat(), "summary": done}
    except Exception:
        await db.rollback()
        run = await db.get(CronRun, run.id)
        run.status, run.finished_at = "failed", now_utc()
        await db.commit()
        raise
