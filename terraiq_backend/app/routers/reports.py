"""Owner dashboard (today / week / season) and downloadable reports (JSON or CSV)."""
import csv
import io
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import (
    Booking,
    BookingRequest,
    DieselLog,
    Farmer,
    Invoice,
    JobLog,
    LoanEmi,
    Machine,
    MaintenanceRecord,
    Payment,
    Season,
    Service,
    SubsidyClaim,
    ToolCheckout,
    User,
    Village,
)
from app.security import OWNER
from app.services.calc import IST, aging_bucket, money, today_ist
from app.services.common import get_setting

router = APIRouter(tags=["reports"])
D0 = Decimal(0)


def _bounds(start: date, end: date) -> tuple[datetime, datetime]:
    return datetime.combine(start, time.min, IST), datetime.combine(end + timedelta(days=1), time.min, IST)


async def period_range(db: AsyncSession, period: str) -> tuple[date, date, str | None]:
    t = today_ist()
    if period == "today":
        return t, t, None
    if period == "week":
        return t - timedelta(days=6), t, None
    s = (await db.execute(select(Season).where(Season.start_date <= t, Season.end_date >= t)
                          .order_by(Season.start_date.desc()))).scalars().first()
    if s is None:
        s = (await db.execute(select(Season).where(Season.start_date <= t).order_by(Season.start_date.desc()))).scalars().first()
    if s is None:
        return t - timedelta(days=119), t, None
    return s.start_date, min(s.end_date, t), s.name_en


async def work_hours_per_day(db: AsyncSession) -> Decimal:
    a, b = await get_setting(db, "work_day_start"), await get_setting(db, "work_day_end")
    ah, am = (int(x) for x in str(a).split(":"))
    bh, bm = (int(x) for x in str(b).split(":"))
    return Decimal(max(60, (bh * 60 + bm) - (ah * 60 + am))) / 60


async def machine_usage(db: AsyncSession, start: date, end: date) -> list[dict]:
    lo, hi = _bounds(start, end)
    avail = await work_hours_per_day(db) * ((end - start).days + 1)
    machines = (await db.execute(select(Machine).where(Machine.status != "retired").order_by(Machine.type, Machine.code))).scalars().all()
    booked: dict[int, Decimal] = {}
    jobs: dict[int, int] = {}
    for mid, iid, s, e in (await db.execute(select(Booking.machine_id, Booking.implement_id, Booking.scheduled_start, Booking.scheduled_end)
                                            .where(Booking.status != "cancelled", Booking.scheduled_start >= lo,
                                                   Booking.scheduled_start < hi))).all():
        h = Decimal(str((e - s).total_seconds() / 3600))
        for m in (mid, iid):
            if m:
                booked[m] = booked.get(m, D0) + h
                jobs[m] = jobs.get(m, 0) + 1
    income = dict((await db.execute(select(JobLog.machine_id, func.sum(JobLog.amount)).where(
        JobLog.status == "confirmed", JobLog.confirmed_at >= lo, JobLog.confirmed_at < hi).group_by(JobLog.machine_id))).all())
    meter = dict((await db.execute(select(JobLog.machine_id, func.sum(JobLog.meter_end - JobLog.meter_start)).where(
        JobLog.meter_end.is_not(None), JobLog.started_at >= lo, JobLog.started_at < hi).group_by(JobLog.machine_id))).all())
    diesel = dict((await db.execute(select(DieselLog.machine_id, func.sum(DieselLog.amount)).where(
        DieselLog.filled_at >= lo, DieselLog.filled_at < hi).group_by(DieselLog.machine_id))).all())
    out = []
    for m in machines:
        b = booked.get(m.id, D0)
        out.append({"machine_id": m.id, "code": m.code, "name": m.name, "type": m.type, "status": m.status,
                    "jobs": jobs.get(m.id, 0), "booked_hours": str(b.quantize(Decimal("0.1"))),
                    "meter_hours": str(Decimal(str(meter.get(m.id) or 0)).quantize(Decimal("0.1"))),
                    "available_hours": str(avail.quantize(Decimal("0.1"))),
                    "utilization_pct": float(round(min(Decimal(100), b * 100 / avail), 1)) if avail else 0.0,
                    "income": str(money(income.get(m.id) or 0)), "diesel": str(money(diesel.get(m.id) or 0))})
    return out


async def money_sum(db: AsyncSession, stmt) -> Decimal:
    return money(Decimal(str((await db.execute(stmt)).scalar_one() or 0)))


@router.get("/dashboard")
async def dashboard(period: Literal["today", "week", "season"] = "today", _: User = Depends(OWNER),
                    db: AsyncSession = Depends(get_db)) -> dict:
    start, end, season = await period_range(db, period)
    lo, hi = _bounds(start, end)
    t = today_ist()
    confirmed = (JobLog.status == "confirmed", JobLog.confirmed_at >= lo, JobLog.confirmed_at < hi)
    work = await money_sum(db, select(func.sum(JobLog.amount)).where(*confirmed))
    tools = await money_sum(db, select(func.sum(ToolCheckout.rent_amount + ToolCheckout.late_amount + ToolCheckout.damage_charge))
                            .where(ToolCheckout.returned_at >= lo, ToolCheckout.returned_at < hi))
    diesel = await money_sum(db, select(func.sum(DieselLog.amount)).where(DieselLog.filled_at >= lo, DieselLog.filled_at < hi))
    repairs = await money_sum(db, select(func.sum(MaintenanceRecord.total_cost)).where(
        MaintenanceRecord.performed_at >= lo, MaintenanceRecord.performed_at < hi))
    wages = await money_sum(db, select(func.sum((JobLog.meter_end - JobLog.meter_start) * User.hourly_pay_rate))
                            .select_from(JobLog).join(User, User.id == JobLog.operator_id).where(*confirmed))
    emis = await money_sum(db, select(func.sum(LoanEmi.amount)).where(LoanEmi.due_date >= start, LoanEmi.due_date <= end))
    income = work + tools
    cost = diesel + repairs + wages + emis
    by_method = {m: str(money(v or 0)) for m, v in (await db.execute(
        select(Payment.method, func.sum(Payment.amount)).where(Payment.paid_at >= lo, Payment.paid_at < hi)
        .group_by(Payment.method))).all()}
    collected = money(sum((Decimal(v) for v in by_method.values()), D0))

    # day-by-day series for the chart
    day = func.date(func.timezone("Asia/Kolkata", JobLog.confirmed_at))
    inc_days = dict((await db.execute(select(day, func.sum(JobLog.amount)).where(*confirmed).group_by(day))).all())
    pday = func.date(func.timezone("Asia/Kolkata", Payment.paid_at))
    col_days = dict((await db.execute(select(pday, func.sum(Payment.amount)).where(Payment.paid_at >= lo, Payment.paid_at < hi)
                                      .group_by(pday))).all())
    series = []
    d = start
    while d <= end:
        series.append({"date": d.isoformat(), "income": float(inc_days.get(d) or 0), "collected": float(col_days.get(d) or 0)})
        d += timedelta(days=1)

    usage = await machine_usage(db, start, end)
    recent = {m for (m,) in (await db.execute(select(Booking.machine_id).where(
        Booking.status != "cancelled", Booking.scheduled_start >= _bounds(t - timedelta(days=3), t)[0],
        Booking.scheduled_start < _bounds(t, t + timedelta(days=1))[1]))).all()}
    recent |= {m for (m,) in (await db.execute(select(Booking.implement_id).where(
        Booking.implement_id.is_not(None), Booking.status != "cancelled",
        Booking.scheduled_start >= _bounds(t - timedelta(days=3), t)[0],
        Booking.scheduled_start < _bounds(t, t + timedelta(days=1))[1]))).all()}
    idle = [u for u in usage if u["status"] == "available" and u["machine_id"] not in recent]

    open_inv = (await db.execute(select(Invoice, Farmer).join(Farmer, Farmer.id == Invoice.farmer_id)
                                 .where(Invoice.status.in_(("unpaid", "partial"))))).all()
    villages = {v.id: v for v in (await db.execute(select(Village))).scalars().all()}
    by_village: dict[int, Decimal] = {}
    by_farmer: dict[int, dict] = {}
    aging = {"0_30": D0, "31_60": D0, "60_plus": D0}
    for inv, f in open_inv:
        bal = inv.total - inv.amount_paid
        by_village[f.village_id] = by_village.get(f.village_id, D0) + bal
        aging[aging_bucket((t - inv.issue_date).days)] += bal
        x = by_farmer.setdefault(f.id, {"farmer_id": f.id, "name": f.name, "phone": f.phone, "village_id": f.village_id,
                                        "balance": D0, "oldest": inv.issue_date})
        x["balance"] += bal
        x["oldest"] = min(x["oldest"], inv.issue_date)
    top = sorted(by_farmer.values(), key=lambda x: -x["balance"])[:5]
    month_end = (t.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    emi_rows = (await db.execute(select(LoanEmi).where(LoanEmi.status == "due", LoanEmi.due_date <= month_end)
                                 .order_by(LoanEmi.due_date))).scalars().all()
    reqs = dict((await db.execute(select(BookingRequest.status, func.count(BookingRequest.id)).where(
        BookingRequest.status.in_(("new", "callback_pending"))).group_by(BookingRequest.status))).all())
    sub_pending = await money_sum(db, select(func.sum(SubsidyClaim.claim_amount)).where(
        SubsidyClaim.status.in_(("applied", "under_review", "approved"))))
    sub_received = await money_sum(db, select(func.sum(SubsidyClaim.amount_received)))
    waiting_ok = (await db.execute(select(func.count(JobLog.id)).where(JobLog.status == "ended"))).scalar_one()
    return {
        "period": period, "from": start.isoformat(), "to": end.isoformat(), "season": season,
        "income": {"total": str(income), "work": str(work), "tools": str(tools)},
        "cost": {"total": str(cost), "diesel": str(diesel), "repairs": str(repairs), "wages": str(wages), "emis": str(emis)},
        "profit": str(money(income - cost)), "collected": str(collected), "collections_by_method": by_method,
        "series": series, "machines": usage, "idle_machines": idle,
        "dues": {"total": str(money(sum(aging.values(), D0))), "aging": {k: str(money(v)) for k, v in aging.items()},
                 "by_village": sorted(({"village_id": k, "name_en": villages[k].name_en, "name_hi": villages[k].name_hi,
                                        "amount": str(money(v))} for k, v in by_village.items()), key=lambda x: -float(x["amount"])),
                 "top": [{**x, "balance": str(money(x["balance"])), "oldest": x["oldest"].isoformat(),
                          "days": (t - x["oldest"]).days} for x in top]},
        "requests": {"new": reqs.get("new", 0), "callback_pending": reqs.get("callback_pending", 0), "waiting_ok": waiting_ok},
        "emis_due": {"count": len(emi_rows), "amount": str(money(sum((e.amount for e in emi_rows), D0))),
                     "overdue": sum(1 for e in emi_rows if e.due_date < t)},
        "subsidy": {"pending": str(sub_pending), "received": str(sub_received)},
    }


# ---------------- reports ----------------
REPORTS = ("jobs", "invoices", "payments", "dues", "diesel", "machines", "maintenance")


async def report_rows(db: AsyncSession, kind: str, start: date, end: date) -> tuple[list[str], list[list]]:
    lo, hi = _bounds(start, end)
    ist = lambda dt: dt.astimezone(IST).strftime("%Y-%m-%d %H:%M") if dt else ""  # noqa: E731
    if kind == "jobs":
        rows = (await db.execute(
            select(JobLog, Booking, Farmer, Village, Service, Machine, User)
            .join(Booking, Booking.id == JobLog.booking_id).join(Farmer, Farmer.id == Booking.farmer_id)
            .join(Village, Village.id == Farmer.village_id).join(Service, Service.id == Booking.service_id)
            .join(Machine, Machine.id == JobLog.machine_id).join(User, User.id == JobLog.operator_id)
            .where(JobLog.started_at >= lo, JobLog.started_at < hi).order_by(JobLog.started_at))).all()
        return (["Started", "Farmer", "Village", "Service", "Machine", "Operator", "Meter hours", "Acres", "Stuck min",
                 "Billable qty", "Unit", "Amount", "Status", "Confirmed via"],
                [[ist(j.started_at), f.name, v.name_en, s.name_en, m.code, u.name,
                  str(j.meter_end - j.meter_start) if j.meter_end is not None else "", str(j.acres_covered or ""),
                  j.stuck_minutes, str(j.billable_qty or ""), s.unit, str(j.amount or ""), j.status, j.confirmed_via or ""]
                 for j, b, f, v, s, m, u in rows])
    if kind == "invoices":
        rows = (await db.execute(select(Invoice, Farmer).join(Farmer, Farmer.id == Invoice.farmer_id)
                                 .where(Invoice.issue_date >= start, Invoice.issue_date <= end).order_by(Invoice.number))).all()
        return (["Bill no", "Date", "Farmer", "Phone", "Subtotal", "Discount", "GST", "Total", "Paid", "Balance", "Status"],
                [[i.number, i.issue_date.isoformat(), f.name, f.phone or "", str(i.subtotal), str(i.discount_total),
                  str(i.gst_amount), str(i.total), str(i.amount_paid), str(money(i.total - i.amount_paid)), i.status]
                 for i, f in rows])
    if kind == "payments":
        rows = (await db.execute(select(Payment, Invoice, Farmer).join(Invoice, Invoice.id == Payment.invoice_id)
                                 .join(Farmer, Farmer.id == Payment.farmer_id)
                                 .where(Payment.paid_at >= lo, Payment.paid_at < hi).order_by(Payment.paid_at))).all()
        return (["Paid at", "Bill no", "Farmer", "Method", "Reference", "Amount"],
                [[ist(p.paid_at), i.number, f.name, p.method.upper(), p.reference or "", str(p.amount)] for p, i, f in rows])
    if kind == "dues":
        t = today_ist()
        rows = (await db.execute(select(Invoice, Farmer, Village).join(Farmer, Farmer.id == Invoice.farmer_id)
                                 .join(Village, Village.id == Farmer.village_id)
                                 .where(Invoice.status.in_(("unpaid", "partial"))).order_by(Village.name_en, Farmer.name))).all()
        return (["Farmer", "Phone", "Village", "Bill no", "Bill date", "Days", "Balance"],
                [[f.name, f.phone or "", v.name_en, i.number, i.issue_date.isoformat(), (t - i.issue_date).days,
                  str(money(i.total - i.amount_paid))] for i, f, v in rows])
    if kind == "diesel":
        from app.routers.fleet import diesel_analysis
        _, per = await diesel_analysis(db)
        rows = (await db.execute(select(DieselLog, Machine).join(Machine, Machine.id == DieselLog.machine_id)
                                 .where(DieselLog.filled_at >= lo, DieselLog.filled_at < hi).order_by(DieselLog.filled_at))).all()
        return (["Filled at", "Machine", "Litres", "Amount", "Meter", "Litres/hour", "Flagged"],
                [[ist(d.filled_at), m.code, str(d.litres), str(d.amount), str(d.meter_reading),
                  str(per.get(d.id, {}).get("lph") or ""), "YES" if per.get(d.id, {}).get("flag") else ""] for d, m in rows])
    if kind == "machines":
        rows = await machine_usage(db, start, end)
        return (["Code", "Machine", "Type", "Jobs", "Booked hours", "Meter hours", "Available hours", "Utilization %",
                 "Income", "Diesel"],
                [[r["code"], r["name"], r["type"], r["jobs"], r["booked_hours"], r["meter_hours"], r["available_hours"],
                  r["utilization_pct"], r["income"], r["diesel"]] for r in rows])
    rows = (await db.execute(select(MaintenanceRecord, Machine).join(Machine, Machine.id == MaintenanceRecord.machine_id)
                             .where(MaintenanceRecord.performed_at >= lo, MaintenanceRecord.performed_at < hi)
                             .order_by(MaintenanceRecord.performed_at))).all()
    return (["Date", "Machine", "Kind", "Work done", "Engine hours", "Labour", "Parts", "Total"],
            [[ist(r.performed_at), m.code, r.kind, r.description, str(r.engine_hours_at), str(r.labour_cost),
              str(r.parts_cost), str(r.total_cost)] for r, m in rows])


@router.get("/reports/{kind}")
async def report(kind: str, date_from: date | None = None, date_to: date | None = None,
                 format: Literal["json", "csv"] = Query("json"), _: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    if kind not in REPORTS:
        raise AppError("not_found", 404)
    end = date_to or today_ist()
    start = date_from or end - timedelta(days=29)
    if start > end:
        raise AppError("validation_error", 422, details={"field": "date_from"})
    cols, rows = await report_rows(db, kind, start, end)
    if format == "json":
        return {"kind": kind, "from": start.isoformat(), "to": end.isoformat(), "columns": cols, "rows": rows}
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols)
    w.writerows(rows)
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="terraiq-{kind}-{start}-{end}.csv"'})
