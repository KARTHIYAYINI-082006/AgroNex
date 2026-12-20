from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError, is_exclusion_violation
from app.models import Booking, BookingRequest, Farmer, Field, JobLog, Machine, OperatorUnavailability, Service, User
from app.schemas import Page
from app.schemas.booking import (
    BookingIn,
    BookingOut,
    CancelIn,
    DelayIn,
    QueueMoveIn,
    RescheduleIn,
    ShiftIn,
    ShiftResult,
    SuggestOut,
)
from app.security import ANY, STAFF
from app.services import messaging
from app.services.calc import IST
from app.services.common import audit, get_or_404, paginate
from app.services.scheduling import create_booking, move_booking, sms_booking, suggest

router = APIRouter(tags=["bookings"])


async def booking_outs(db: AsyncSession, rows: list[Booking]) -> list[BookingOut]:
    if not rows:
        return []
    fids = {b.farmer_id for b in rows}
    flids = {b.field_id for b in rows}
    farmers = {f.id: f for f in (await db.execute(select(Farmer).where(Farmer.id.in_(fids)))).scalars().all()}
    fields = {f.id: f for f in (await db.execute(select(Field).where(Field.id.in_(flids)))).scalars().all()}
    jobs = dict((await db.execute(select(JobLog.booking_id, JobLog.status)
                                  .where(JobLog.booking_id.in_([b.id for b in rows])))).all())
    out = []
    for b in rows:
        o = BookingOut.model_validate(b)
        f, fl = farmers.get(b.farmer_id), fields.get(b.field_id)
        o.farmer_name, o.farmer_phone = (f.name, f.phone) if f else ("", None)
        o.village_id, o.field_name = (fl.village_id, fl.name) if fl else (0, "")
        o.job_status = jobs.get(b.id)
        out.append(o)
    return out


# ---------- fair queue ----------
@router.get("/queue")
async def queue(service_id: int | None = None, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    from app.routers.requests import request_outs

    stmt = select(BookingRequest).where(BookingRequest.status == "new").order_by(BookingRequest.queue_key, BookingRequest.id)
    if service_id:
        stmt = stmt.where(BookingRequest.service_id == service_id)
    rows = (await db.execute(stmt)).scalars().all()
    items = sorted(await request_outs(db, list(rows)), key=lambda r: (r.service_id or 0, r.queue_position or 0))
    return {"items": [i.model_dump(mode="json") for i in items]}


@router.post("/queue/{rid}/move")
async def queue_move(rid: int, body: QueueMoveIn, me: User = Depends(ANY), db: AsyncSession = Depends(get_db)) -> dict:
    """Owner-only queue override: place a request just before another one. Reason is mandatory and audited."""
    if me.role != "owner":
        raise AppError("forbidden", 403)
    r = await get_or_404(db, BookingRequest, rid)
    target = await get_or_404(db, BookingRequest, body.before_request_id)
    if r.status != "new" or target.status != "new" or r.service_id != target.service_id:
        raise AppError("invalid_state", 409)
    old = r.queue_key
    r.queue_key = target.queue_key - timedelta(seconds=1)
    r.queue_override_reason, r.queue_override_by = body.reason, me.id
    await audit(db, me.id, "queue.override", "booking_request", rid, reason=body.reason,
                data={"from": old.isoformat(), "to": r.queue_key.isoformat(), "before": target.id})
    await db.commit()
    return {"ok": True}


@router.get("/requests/{rid}/suggest", response_model=SuggestOut | None)
async def suggest_slot(rid: int, from_date: date | None = None, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    r = await get_or_404(db, BookingRequest, rid)
    if not (r.service_id and r.field_id):
        raise AppError("invalid_state", 409)
    p = await suggest(db, r, from_date)
    if p is None:
        return None
    return SuggestOut(start=p.start, end=p.end, blocked_from=p.blocked_from, travel_minutes=p.travel_minutes,
                      machine_id=p.machine_id, implement_id=p.implement_id, operator_id=p.operator_id)


# ---------- bookings ----------
@router.post("/bookings", response_model=BookingOut, status_code=201)
async def book(body: BookingIn, bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    req = await get_or_404(db, BookingRequest, body.request_id)
    b = await create_booking(db, req, body.start, body.machine_id, body.implement_id, body.operator_id, me, body.override_reason)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return (await booking_outs(db, [b]))[0]


@router.get("/bookings", response_model=Page[BookingOut])
async def list_bookings(on: date | None = None, status: str | None = None, farmer_id: int | None = None,
                        machine_id: int | None = None, operator_id: int | None = None, upcoming: bool = False,
                        page: int = 1, page_size: int = Query(50, le=200), _: User = Depends(STAFF),
                        db: AsyncSession = Depends(get_db)):
    stmt = select(Booking).order_by(Booking.scheduled_start)
    if on:
        s = datetime.combine(on, time(0), IST)
        stmt = stmt.where(Booking.scheduled_start >= s, Booking.scheduled_start < s + timedelta(days=1))
    if status == "active":
        stmt = stmt.where(Booking.status.in_(("scheduled", "in_progress", "delayed")))
    elif status:
        stmt = stmt.where(Booking.status == status)
    if upcoming:
        stmt = stmt.where(Booking.scheduled_end >= datetime.now(IST) - timedelta(hours=12))
    for col, val in ((Booking.farmer_id, farmer_id), (Booking.machine_id, machine_id), (Booking.operator_id, operator_id)):
        if val:
            stmt = stmt.where(col == val)
    if status in ("completed", "cancelled"):
        stmt = stmt.order_by(None).order_by(Booking.scheduled_start.desc())
    p = await paginate(db, stmt, page, page_size)
    p["items"] = await booking_outs(db, list(p["items"]))
    return p


@router.get("/bookings/{bid}", response_model=BookingOut)
async def get_booking(bid: int, _: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    return (await booking_outs(db, [await get_or_404(db, Booking, bid)]))[0]


@router.post("/bookings/{bid}/reschedule", response_model=BookingOut)
async def reschedule(bid: int, body: RescheduleIn, bg: BackgroundTasks, me: User = Depends(STAFF),
                     db: AsyncSession = Depends(get_db)):
    b = await get_or_404(db, Booking, bid)
    await move_booking(db, b, body.start, body.machine_id, body.implement_id, body.operator_id, me, body.reason)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return (await booking_outs(db, [b]))[0]


@router.post("/bookings/shift", response_model=ShiftResult)
async def bulk_shift(body: ShiftIn, bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Rain reschedule: move all bookings of a date by N days. Each move is re-validated on its own."""
    s = datetime.combine(body.date, time(0), IST)
    stmt = (select(Booking).where(Booking.scheduled_start >= s, Booking.scheduled_start < s + timedelta(days=1),
                                  Booking.status.in_(("scheduled", "delayed"))).order_by(Booking.scheduled_start))
    if body.service_id:
        stmt = stmt.where(Booking.service_id == body.service_id)
    rows = (await db.execute(stmt)).scalars().all()
    moved, failed = [], []
    for b in rows:
        try:
            async with db.begin_nested():
                await move_booking(db, b, b.scheduled_start + timedelta(days=body.days), None, None, None, me, body.reason)
            moved.append(b.id)
        except (AppError, IntegrityError) as e:
            code = e.code if isinstance(e, AppError) else ("booking_clash" if is_exclusion_violation(e) else "conflict")
            await db.refresh(b)
            failed.append({"booking_id": b.id, "farmer_id": b.farmer_id, "code": code})
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return ShiftResult(moved=moved, failed=failed)


@router.post("/bookings/{bid}/cancel", response_model=BookingOut)
async def cancel(bid: int, body: CancelIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    b = await get_or_404(db, Booking, bid)
    if b.status not in ("scheduled", "delayed"):
        raise AppError("invalid_state", 409)
    b.status = "cancelled"
    if b.request_id:
        req = await db.get(BookingRequest, b.request_id)
        if body.requeue:
            req.status = "new"  # keeps its original queue place
        else:  # not coming back: close it, or it stays "scheduled" with no live booking
            req.status, req.close_reason = "closed", body.reason
    await audit(db, me.id, "booking.cancel", "booking", bid, reason=body.reason)
    await db.commit()
    return (await booking_outs(db, [b]))[0]


@router.post("/bookings/{bid}/delay", response_model=BookingOut)
async def mark_delayed(bid: int, body: DelayIn, bg: BackgroundTasks, me: User = Depends(STAFF),
                       db: AsyncSession = Depends(get_db)):
    b = await get_or_404(db, Booking, bid)
    if b.status not in ("scheduled", "delayed"):
        raise AppError("invalid_state", 409)
    b.status, b.delay_reason = "delayed", body.reason
    await sms_booking(db, b, "delay_breakdown")
    await audit(db, me.id, "booking.delay", "booking", bid, reason=body.reason)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return (await booking_outs(db, [b]))[0]


# ---------- availability board ----------
@router.get("/board")
async def board(on: date, days: int = Query(1, ge=1, le=7), _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    s = datetime.combine(on, time(0), IST)
    e = s + timedelta(days=days)
    rows = (await db.execute(select(Booking).where(Booking.status != "cancelled", Booking.blocked_to > s,
                                                   Booking.blocked_from < e).order_by(Booking.blocked_from))).scalars().all()
    outs = await booking_outs(db, list(rows))
    svc = {x.id: x for x in (await db.execute(select(Service))).scalars().all()}
    machines = (await db.execute(select(Machine).where(Machine.status != "retired").order_by(Machine.type, Machine.code))).scalars().all()
    ops = (await db.execute(select(User).where(User.role == "operator", User.active.is_(True)).order_by(User.name))).scalars().all()
    leave = (await db.execute(select(OperatorUnavailability).where(OperatorUnavailability.to_ts > s,
                                                                   OperatorUnavailability.from_ts < e))).scalars().all()

    def block(o: BookingOut) -> dict:
        sv = svc[o.service_id]
        return {"booking_id": o.id, "blocked_from": o.blocked_from.isoformat(), "start": o.scheduled_start.isoformat(),
                "end": o.scheduled_end.isoformat(), "travel_minutes": o.travel_minutes, "status": o.status,
                "farmer": o.farmer_name, "village_id": o.village_id, "service_en": sv.name_en, "service_hi": sv.name_hi,
                "acres": str(o.est_acres)}

    res = []
    for m in machines:
        res.append({"kind": "machine", "id": m.id, "label": m.code, "name": m.name, "type": m.type, "status": m.status,
                    "blocks": [block(o) for o in outs if o.machine_id == m.id or o.implement_id == m.id], "away": []})
    for op in ops:
        res.append({"kind": "operator", "id": op.id, "label": op.name, "name": op.phone, "type": "operator", "status": "available",
                    "blocks": [block(o) for o in outs if o.operator_id == op.id],
                    "away": [{"from": u.from_ts.isoformat(), "to": u.to_ts.isoformat(), "reason": u.reason}
                             for u in leave if u.operator_id == op.id]})
    return {"from": s.isoformat(), "to": e.isoformat(), "rows": res}
