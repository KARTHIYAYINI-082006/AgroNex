from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import (
    Booking,
    Farmer,
    Invoice,
    InvoiceItem,
    JobLog,
    Payment,
    PaymentPromise,
    ToolCheckout,
    User,
    Village,
)
from app.schemas import ORM, Page
from app.schemas.ops import ReasonIn
from app.security import STAFF
from app.services import messaging
from app.services.billing import add_payment, balance, create_invoice, unbilled
from app.services.calc import aging_bucket, money, today_ist
from app.services.common import all_settings, audit, get_or_404, paginate, require_reason
from app.services.pdf import invoice_pdf

router = APIRouter(tags=["billing"])


class InvoiceIn(BaseModel):
    farmer_id: int
    job_ids: list[int] | None = None
    checkout_ids: list[int] | None = None


class PaymentIn(BaseModel):
    amount: Decimal = Field(gt=0)
    method: Literal["cash", "upi"]
    reference: str | None = Field(default=None, max_length=80)


class PromiseIn(BaseModel):
    promised_date: date
    note: str | None = Field(default=None, max_length=300)


class ItemOut(ORM):
    id: int
    line_type: str
    service_date: date
    description: str
    field_name: str | None
    qty: Decimal
    unit: str
    rate: Decimal
    stuck_minutes: int
    discount_pct: Decimal
    discount_amount: Decimal
    amount: Decimal
    job_log_id: int | None
    tool_checkout_id: int | None


class PaymentOut(ORM):
    id: int
    invoice_id: int
    farmer_id: int
    amount: Decimal
    method: str
    reference: str | None
    paid_at: datetime


class PaymentRow(PaymentOut):
    farmer_name: str = ""
    invoice_number: str = ""


class PromiseOut(ORM):
    id: int
    invoice_id: int | None
    promised_date: date
    note: str | None
    status: str


class InvoiceOut(ORM):
    id: int
    number: str
    farmer_id: int
    issue_date: date
    subtotal: Decimal
    discount_total: Decimal
    gst_amount: Decimal
    total: Decimal
    amount_paid: Decimal
    status: str
    last_reminder_on: date | None
    notes: str | None
    farmer_name: str = ""
    farmer_phone: str | None = None
    balance: Decimal = Decimal(0)


class InvoiceDetail(InvoiceOut):
    items: list[ItemOut] = []
    payments: list[PaymentOut] = []
    promises: list[PromiseOut] = []
    village_id: int | None = None


async def inv_outs(db: AsyncSession, rows: list[Invoice]) -> list[InvoiceOut]:
    fm = {f.id: f for f in (await db.execute(select(Farmer).where(Farmer.id.in_({r.farmer_id for r in rows} or {0})))).scalars().all()}
    out = []
    for r in rows:
        o = InvoiceOut.model_validate(r)
        o.farmer_name, o.farmer_phone, o.balance = fm[r.farmer_id].name, fm[r.farmer_id].phone, balance(r)
        out.append(o)
    return out


async def detail(db: AsyncSession, inv: Invoice) -> InvoiceDetail:
    base = (await inv_outs(db, [inv]))[0]
    d = InvoiceDetail(**base.model_dump())
    d.items = [ItemOut.model_validate(i) for i in (await db.execute(select(InvoiceItem).where(
        InvoiceItem.invoice_id == inv.id).order_by(InvoiceItem.service_date, InvoiceItem.id))).scalars().all()]
    d.payments = [PaymentOut.model_validate(p) for p in (await db.execute(select(Payment).where(
        Payment.invoice_id == inv.id).order_by(Payment.paid_at))).scalars().all()]
    d.promises = [PromiseOut.model_validate(p) for p in (await db.execute(select(PaymentPromise).where(
        PaymentPromise.invoice_id == inv.id).order_by(PaymentPromise.id.desc()))).scalars().all()]
    d.village_id = (await db.get(Farmer, inv.farmer_id)).village_id
    return d


@router.get("/billing/unbilled")
async def unbilled_summary(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    """Farmers with confirmed jobs or returned tools that are not on a bill yet."""
    jobs = (await db.execute(select(Booking.farmer_id, func.count(JobLog.id), func.sum(JobLog.amount))
                             .join(JobLog, JobLog.booking_id == Booking.id)
                             .where(JobLog.status == "confirmed", JobLog.invoice_id.is_(None)).group_by(Booking.farmer_id))).all()
    tools = (await db.execute(select(ToolCheckout.farmer_id, func.count(ToolCheckout.id),
                                     func.sum(ToolCheckout.rent_amount + ToolCheckout.late_amount + ToolCheckout.excess_damage))
                              .where(ToolCheckout.returned_at.is_not(None), ToolCheckout.invoice_id.is_(None))
                              .group_by(ToolCheckout.farmer_id))).all()
    agg: dict[int, dict] = {}
    for fid, n, amt in jobs:
        agg.setdefault(fid, {"farmer_id": fid, "jobs": 0, "tools": 0, "amount": Decimal(0)})
        agg[fid]["jobs"], agg[fid]["amount"] = n, agg[fid]["amount"] + (amt or 0)
    for fid, n, amt in tools:
        agg.setdefault(fid, {"farmer_id": fid, "jobs": 0, "tools": 0, "amount": Decimal(0)})
        agg[fid]["tools"], agg[fid]["amount"] = n, agg[fid]["amount"] + (amt or 0)
    farmers = {f.id: f for f in (await db.execute(select(Farmer).where(Farmer.id.in_(list(agg) or [0])))).scalars().all()}
    items = sorted(({**v, "farmer_name": farmers[k].name, "phone": farmers[k].phone, "village_id": farmers[k].village_id,
                     "amount": str(money(v["amount"]))} for k, v in agg.items()), key=lambda x: x["farmer_name"])
    return {"items": items}


@router.get("/billing/unbilled/{farmer_id}")
async def unbilled_detail(farmer_id: int, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    jobs, tools = await unbilled(db, farmer_id)
    return {
        "jobs": [{"job_id": j.id, "booking_id": b.id, "service_id": b.service_id, "date": j.started_at.isoformat(),
                  "qty": str(j.billable_qty), "amount": str(j.amount), "stuck_minutes": j.stuck_minutes,
                  "acre_mismatch": j.acre_mismatch} for j, b in jobs],
        "tools": [{"checkout_id": t.id, "tool_id": t.tool_id, "returned_at": t.returned_at.isoformat(),
                   "amount": str(t.rent_amount + t.late_amount + t.excess_damage), "late_days": t.late_days} for t in tools],
    }


@router.post("/invoices", response_model=InvoiceDetail, status_code=201)
async def new_invoice(body: InvoiceIn, bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    inv = await create_invoice(db, body.farmer_id, me, body.job_ids, body.checkout_ids)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await detail(db, inv)


@router.post("/invoices/bill-all")
async def bill_all(bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    """One clear bill per farmer for everything not billed yet."""
    summary = await unbilled_summary(me, db)
    made = []
    for row in summary["items"]:
        inv = await create_invoice(db, row["farmer_id"], me)
        made.append(inv.number)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return {"created": made}


@router.get("/invoices", response_model=Page[InvoiceOut])
async def list_invoices(status: str | None = None, farmer_id: int | None = None, q: str | None = None, page: int = 1,
                        page_size: int = Query(30, le=200), _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    stmt = select(Invoice).join(Farmer, Farmer.id == Invoice.farmer_id).order_by(Invoice.id.desc())
    if status == "open":
        stmt = stmt.where(Invoice.status.in_(("unpaid", "partial")))
    elif status:
        stmt = stmt.where(Invoice.status == status)
    if farmer_id:
        stmt = stmt.where(Invoice.farmer_id == farmer_id)
    if q:
        stmt = stmt.where(or_(Invoice.number.ilike(f"%{q}%"), Farmer.name.ilike(f"%{q}%"), Farmer.phone.ilike(f"%{q}%")))
    p = await paginate(db, stmt, page, page_size)
    p["items"] = await inv_outs(db, list(p["items"]))
    return p


@router.get("/invoices/{iid}", response_model=InvoiceDetail)
async def get_invoice(iid: int, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    return await detail(db, await get_or_404(db, Invoice, iid))


async def pdf_response(db: AsyncSession, inv: Invoice) -> Response:
    items = (await db.execute(select(InvoiceItem).where(InvoiceItem.invoice_id == inv.id)
                              .order_by(InvoiceItem.service_date, InvoiceItem.id))).scalars().all()
    pays = (await db.execute(select(Payment).where(Payment.invoice_id == inv.id).order_by(Payment.paid_at))).scalars().all()
    farmer = await db.get(Farmer, inv.farmer_id)
    village = await db.get(Village, farmer.village_id)
    data = invoice_pdf(inv, list(items), list(pays), farmer, village, await all_settings(db))
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{inv.number}.pdf"'})


@router.get("/invoices/{iid}/pdf")
async def invoice_pdf_download(iid: int, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    return await pdf_response(db, await get_or_404(db, Invoice, iid))


@router.post("/invoices/{iid}/payments", response_model=InvoiceDetail)
async def pay(iid: int, body: PaymentIn, bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    inv = (await db.execute(select(Invoice).where(Invoice.id == iid).with_for_update())).scalar_one_or_none()
    if inv is None:
        raise AppError("not_found", 404)
    if body.method == "upi" and not body.reference:
        raise AppError("validation_error", 422, details={"reference": "UPI reference required"})
    await add_payment(db, inv, body.amount, body.method, body.reference, me)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await detail(db, inv)


@router.post("/invoices/{iid}/promise", response_model=InvoiceDetail)
async def promise(iid: int, body: PromiseIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """'Will pay after the crop is sold at the mandi' — reminders pause until this date."""
    inv = await get_or_404(db, Invoice, iid)
    if inv.status not in ("unpaid", "partial") or body.promised_date < today_ist():
        raise AppError("invalid_state", 409)
    for old in (await db.execute(select(PaymentPromise).where(PaymentPromise.invoice_id == iid,
                                                              PaymentPromise.status == "open"))).scalars().all():
        old.status = "broken" if old.promised_date < today_ist() else "kept"
    db.add(PaymentPromise(farmer_id=inv.farmer_id, invoice_id=iid, promised_date=body.promised_date, note=body.note,
                          created_by=me.id))
    await audit(db, me.id, "invoice.promise", "invoice", iid, data={"date": body.promised_date.isoformat()})
    await db.commit()
    return await detail(db, inv)


@router.get("/dues")
async def dues(village_id: int | None = None, q: str | None = None, _: User = Depends(STAFF),
               db: AsyncSession = Depends(get_db)) -> dict:
    """Money owed: per farmer with aging (0–30, 31–60, 60+ days), by village, and pay-after-mandi promises."""
    today = today_ist()
    rows = (await db.execute(select(Invoice, Farmer).join(Farmer, Farmer.id == Invoice.farmer_id)
                             .where(Invoice.status.in_(("unpaid", "partial"))))).all()
    promises = {p.farmer_id: p for p in (await db.execute(select(PaymentPromise).where(PaymentPromise.status == "open")
                                                          .order_by(PaymentPromise.promised_date))).scalars().all()}
    villages = {v.id: v for v in (await db.execute(select(Village))).scalars().all()}
    farmers: dict[int, dict] = {}
    aging = {"0_30": Decimal(0), "31_60": Decimal(0), "60_plus": Decimal(0)}
    by_village: dict[int, Decimal] = {}
    for inv, f in rows:
        if village_id and f.village_id != village_id:
            continue
        if q and q.lower() not in f.name.lower() and q not in (f.phone or ""):
            continue
        bal = balance(inv)
        bucket = aging_bucket((today - inv.issue_date).days)
        aging[bucket] += bal
        by_village[f.village_id] = by_village.get(f.village_id, Decimal(0)) + bal
        d = farmers.setdefault(f.id, {"farmer_id": f.id, "name": f.name, "phone": f.phone, "village_id": f.village_id,
                                      "balance": Decimal(0), "invoices": 0, "oldest": inv.issue_date,
                                      "buckets": {"0_30": Decimal(0), "31_60": Decimal(0), "60_plus": Decimal(0)},
                                      "last_reminder_on": None})
        d["balance"] += bal
        d["invoices"] += 1
        d["buckets"][bucket] += bal
        d["oldest"] = min(d["oldest"], inv.issue_date)
        if inv.last_reminder_on and (not d["last_reminder_on"] or inv.last_reminder_on > d["last_reminder_on"]):
            d["last_reminder_on"] = inv.last_reminder_on
    items = []
    for fid, d in farmers.items():
        p = promises.get(fid)
        items.append({**d, "balance": str(money(d["balance"])), "oldest": d["oldest"].isoformat(),
                      "days": (today - d["oldest"]).days, "buckets": {k: str(money(v)) for k, v in d["buckets"].items()},
                      "last_reminder_on": d["last_reminder_on"].isoformat() if d["last_reminder_on"] else None,
                      "promise": {"date": p.promised_date.isoformat(), "note": p.note} if p else None})
    items.sort(key=lambda x: -float(x["balance"]))
    return {
        "items": items, "total": str(money(sum(aging.values(), Decimal(0)))),
        "aging": {k: str(money(v)) for k, v in aging.items()},
        "by_village": sorted(({"village_id": k, "name_en": villages[k].name_en, "name_hi": villages[k].name_hi,
                               "amount": str(money(v))} for k, v in by_village.items()), key=lambda x: -float(x["amount"])),
    }


@router.get("/payments", response_model=Page[PaymentRow])
async def list_payments(method: str | None = None, farmer_id: int | None = None, page: int = 1,
                        page_size: int = Query(50, le=200), _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    stmt = select(Payment).order_by(Payment.paid_at.desc())
    if method:
        stmt = stmt.where(Payment.method == method)
    if farmer_id:
        stmt = stmt.where(Payment.farmer_id == farmer_id)
    res = await paginate(db, stmt, page, page_size)
    fm = {f.id: f.name for f in (await db.execute(select(Farmer).where(Farmer.id.in_({p.farmer_id for p in res["items"]} or {0})))).scalars().all()}
    im = {x.id: x.number for x in (await db.execute(select(Invoice).where(Invoice.id.in_({p.invoice_id for p in res["items"]} or {0})))).scalars().all()}
    res["items"] = [PaymentRow.model_validate(p).model_copy(update={"farmer_name": fm.get(p.farmer_id, ""),
                                                                    "invoice_number": im.get(p.invoice_id, "")}) for p in res["items"]]
    return res


@router.post("/invoices/{iid}/void", response_model=InvoiceDetail)
async def void(iid: int, body: ReasonIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Void an unpaid bill (e.g. wrong lines): its jobs/tools become billable again. Audited."""
    inv = await get_or_404(db, Invoice, iid)
    if inv.amount_paid > 0 or inv.status == "void":
        raise AppError("invalid_state", 409)
    inv.status = "void"
    for j in (await db.execute(select(JobLog).where(JobLog.invoice_id == iid))).scalars().all():
        j.invoice_id = None
    for t in (await db.execute(select(ToolCheckout).where(ToolCheckout.invoice_id == iid))).scalars().all():
        t.invoice_id = None
    await audit(db, me.id, "invoice.void", "invoice", iid, reason=require_reason(body.reason), data={"number": inv.number, "total": str(inv.total)})
    await db.commit()
    return await detail(db, inv)
