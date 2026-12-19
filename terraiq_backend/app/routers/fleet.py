from datetime import datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Booking, Breakdown, DieselLog, Machine, User
from app.schemas import ORM, Page
from app.schemas.booking import BookingOut
from app.security import ANY, MECHANIC, OPERATOR, STAFF
from app.services import messaging, storage
from app.services.calc import now_utc
from app.services.common import all_settings, get_or_404, paginate
from app.services.jobs import bump_engine_hours
from app.services.scheduling import sms_booking

router = APIRouter(tags=["fleet"])


# ---------- diesel ----------
class DieselOut(ORM):
    id: int
    machine_id: int
    booking_id: int | None
    litres: Decimal
    amount: Decimal
    meter_reading: Decimal
    photo_url: str | None
    entered_by: int | None
    filled_at: datetime
    flagged: bool = False
    litres_per_hour: Decimal | None = None


@router.post("/diesel", response_model=DieselOut, status_code=201)
async def add_diesel(machine_id: int = Form(...), litres: Decimal = Form(..., gt=0, le=1000),
                     amount: Decimal = Form(..., ge=0), meter_reading: Decimal = Form(..., ge=0),
                     booking_id: int | None = Form(None), photo: UploadFile | None = File(None),
                     me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    """Every diesel fill is noted against the machine and (optionally) the job."""
    m = await get_or_404(db, Machine, machine_id)
    if booking_id:
        b = await get_or_404(db, Booking, booking_id)
        if b.machine_id != m.id:
            raise AppError("validation_error", 422, details={"booking_id": "not this machine"})
    url = await storage.upload_file(photo, "image", "diesel") if photo and photo.filename else None
    row = DieselLog(machine_id=m.id, booking_id=booking_id, litres=litres, amount=amount, meter_reading=meter_reading,
                    photo_url=url, entered_by=me.id, filled_at=now_utc())
    db.add(row)
    await bump_engine_hours(db, m.id, meter_reading)
    await db.commit()
    return row


async def diesel_analysis(db: AsyncSession, machine_id: int | None = None) -> tuple[list[dict], dict[int, dict]]:
    """Litres per engine hour per machine; a fill is flagged when its consumption > factor × machine average."""
    factor = Decimal(str((await all_settings(db)).get("diesel_flag_factor") or 1.3))
    stmt = select(DieselLog).order_by(DieselLog.machine_id, DieselLog.meter_reading, DieselLog.filled_at)
    if machine_id:
        stmt = stmt.where(DieselLog.machine_id == machine_id)
    rows = (await db.execute(stmt)).scalars().all()
    by: dict[int, list[DieselLog]] = {}
    for r in rows:
        by.setdefault(r.machine_id, []).append(r)
    per_fill: dict[int, dict] = {}
    summary = []
    for mid, fills in by.items():
        litres_after_first = sum((f.litres for f in fills[1:]), Decimal(0))
        hours = fills[-1].meter_reading - fills[0].meter_reading if len(fills) > 1 else Decimal(0)
        avg = (litres_after_first / hours) if hours > 0 else None
        flagged = 0
        for prev, cur in zip(fills, fills[1:], strict=False):
            h = cur.meter_reading - prev.meter_reading
            lph = (cur.litres / h) if h > 0 else None
            flag = bool(avg and lph and lph > avg * factor)
            flagged += flag
            per_fill[cur.id] = {"lph": lph.quantize(Decimal("0.01")) if lph else None, "flag": flag}
        summary.append({"machine_id": mid, "fills": len(fills), "litres": sum((f.litres for f in fills), Decimal(0)),
                        "amount": sum((f.amount for f in fills), Decimal(0)), "engine_hours": hours,
                        "avg_litres_per_hour": avg.quantize(Decimal("0.01")) if avg else None, "flagged_fills": flagged})
    return summary, per_fill


@router.get("/diesel", response_model=Page[DieselOut])
async def list_diesel(machine_id: int | None = None, flagged: bool = False, page: int = 1,
                      page_size: int = Query(50, le=200), _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    _, per = await diesel_analysis(db, machine_id)
    stmt = select(DieselLog).order_by(DieselLog.filled_at.desc())
    if machine_id:
        stmt = stmt.where(DieselLog.machine_id == machine_id)
    if flagged:
        stmt = stmt.where(DieselLog.id.in_([k for k, v in per.items() if v["flag"]] or [0]))
    p = await paginate(db, stmt, page, page_size)
    out = []
    for r in p["items"]:
        o = DieselOut.model_validate(r)
        o.flagged, o.litres_per_hour = per.get(r.id, {}).get("flag", False), per.get(r.id, {}).get("lph")
        out.append(o)
    p["items"] = out
    return p


@router.get("/diesel/report")
async def diesel_report(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    summary, _ = await diesel_analysis(db)
    return {"items": summary}


# ---------- breakdowns ----------
class BreakdownOut(ORM):
    id: int
    machine_id: int
    booking_id: int | None
    reported_by: int | None
    mechanic_id: int | None
    description: str
    photo_url: str | None
    status: str
    reported_at: datetime
    acknowledged_at: datetime | None
    fixed_at: datetime | None
    affected: int = 0


class BreakdownStatusIn(BaseModel):
    status: str


async def affected_bookings(db: AsyncSession, machine_id: int) -> list[Booking]:
    now = now_utc()
    return list((await db.execute(select(Booking).where(
        or_(Booking.machine_id == machine_id, Booking.implement_id == machine_id),
        Booking.status.in_(("scheduled", "delayed")), Booking.scheduled_start >= now - timedelta(hours=12),
        Booking.scheduled_start < now + timedelta(days=4)).order_by(Booking.scheduled_start))).scalars().all())


@router.post("/breakdowns", response_model=BreakdownOut, status_code=201)
async def report_breakdown(bg: BackgroundTasks, machine_id: int = Form(...), description: str = Form(..., min_length=3),
                           booking_id: int | None = Form(None), photo: UploadFile | None = File(None),
                           me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    """Machine → breakdown; mechanic + staff alerted at once; waiting farmers (today + 3 days) get a delay SMS."""
    m = await get_or_404(db, Machine, machine_id)
    url = await storage.upload_file(photo, "image", "breakdowns") if photo and photo.filename else None
    bd = Breakdown(machine_id=m.id, booking_id=booking_id, reported_by=me.id, description=description, photo_url=url,
                   status="reported", reported_at=now_utc())
    db.add(bd)
    m.status = "breakdown"
    await db.flush()
    affected = await affected_bookings(db, m.id)
    for b in affected:
        b.status, b.delay_reason = "delayed", f"Breakdown: {m.code}"
        await sms_booking(db, b, "delay_breakdown")
    text_en = f"BREAKDOWN {m.code} ({m.name}): {description}. Reported by {me.name} ({me.phone}). {len(affected)} booking(s) affected."
    text_hi = f"खराबी {m.code} ({m.name}): {description}। रिपोर्ट: {me.name} ({me.phone})। {len(affected)} बुकिंग प्रभावित।"
    await messaging.notify_users(db, ("mechanic", "staff"), "breakdown_alert", f"Breakdown: {m.code}", text_en, text_hi,
                                 "breakdown", bd.id, sms=True, email=True)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    out = BreakdownOut.model_validate(bd)
    out.affected = len(affected)
    return out


@router.get("/breakdowns", response_model=list[BreakdownOut])
async def list_breakdowns(open_only: bool = True, _: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    stmt = select(Breakdown).order_by(Breakdown.reported_at.desc()).limit(100)
    if open_only:
        stmt = stmt.where(Breakdown.status != "fixed")
    rows = (await db.execute(stmt)).scalars().all()
    out = []
    for r in rows:
        o = BreakdownOut.model_validate(r)
        if r.status != "fixed":
            o.affected = len(await affected_bookings(db, r.machine_id))
        out.append(o)
    return out


@router.get("/breakdowns/{bid}/affected", response_model=list[BookingOut])
async def breakdown_affected(bid: int, _: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    from app.routers.bookings import booking_outs

    bd = await get_or_404(db, Breakdown, bid)
    return await booking_outs(db, await affected_bookings(db, bd.machine_id))


@router.post("/breakdowns/{bid}/status", response_model=BreakdownOut)
async def breakdown_status(bid: int, body: BreakdownStatusIn, me: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    bd = await get_or_404(db, Breakdown, bid)
    order = ["reported", "acknowledged", "fixing"]
    if body.status not in ("acknowledged", "fixing") or bd.status == "fixed" or order.index(body.status) < order.index(bd.status):
        raise AppError("invalid_state", 409)
    bd.status = body.status
    if body.status == "acknowledged":
        bd.acknowledged_at, bd.mechanic_id = now_utc(), me.id
    elif bd.mechanic_id is None:
        bd.mechanic_id = me.id
    await db.commit()
    return BreakdownOut.model_validate(bd)
