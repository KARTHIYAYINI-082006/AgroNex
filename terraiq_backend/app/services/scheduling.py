"""Scheduling core: travel, blocked intervals, validation (service layer + DB exclusion constraints),
fair queue, suggest-slot, reschedule and bulk shift."""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.models import (
    Booking,
    BookingRequest,
    Farmer,
    FarmerGroup,
    Field,
    GroupBooking,
    Machine,
    OperatorUnavailability,
    Service,
    User,
    Village,
    VillageTravel,
)
from app.services import messaging
from app.services.calc import IST, estimate_job_minutes, haversine_km, now_utc, service_status, travel_minutes
from app.services.common import all_settings, audit

ACTIVE = ("scheduled", "in_progress", "delayed", "completed")
SLOT_STEP = timedelta(minutes=15)


@dataclass
class Plan:
    start: datetime
    end: datetime
    blocked_from: datetime
    travel_minutes: int
    travel_from_village_id: int | None
    machine_id: int
    implement_id: int | None
    operator_id: int


class TravelCalc:
    def __init__(self, villages: dict[int, Village], overrides: dict[tuple[int, int], int], speed: float):
        self.v, self.o, self.speed = villages, overrides, speed

    def minutes(self, a: int | None, b: int | None) -> int:
        if a is None or b is None:
            return 10
        if (a, b) in self.o:
            return self.o[(a, b)]
        if (b, a) in self.o:
            return self.o[(b, a)]
        va, vb = self.v.get(a), self.v.get(b)
        if not va or not vb:
            return 10
        return travel_minutes(haversine_km(float(va.lat), float(va.lng), float(vb.lat), float(vb.lng)), self.speed)


async def load_travel(db: AsyncSession, settings: dict) -> TravelCalc:
    villages = {v.id: v for v in (await db.execute(select(Village))).scalars().all()}
    overrides = {(t.from_village_id, t.to_village_id): t.minutes for t in (await db.execute(select(VillageTravel))).scalars().all()}
    return TravelCalc(villages, overrides, float(settings.get("travel_speed_kmph") or 25))


def job_minutes(service: Service, acres: Decimal, settings: dict) -> int:
    return estimate_job_minutes(service.unit, acres, service.acres_per_hour,
                                Decimal(str(settings.get("hours_per_acre_rotavator") or 1)))


def day_bounds(d: date, settings: dict) -> tuple[datetime, datetime]:
    s = time.fromisoformat(settings.get("work_day_start") or "06:00")
    e = time.fromisoformat(settings.get("work_day_end") or "19:00")
    return datetime.combine(d, s, IST), datetime.combine(d, e, IST)


@dataclass
class Busy:
    booking_id: int
    blocked_from: datetime
    blocked_to: datetime
    start: datetime
    village_id: int


async def busy_for(db: AsyncSession, col, rid: int, lo: datetime, hi: datetime, exclude: int | None) -> list[Busy]:
    stmt = (select(Booking.id, Booking.blocked_from, Booking.blocked_to, Booking.scheduled_start, Field.village_id)
            .join(Field, Field.id == Booking.field_id)
            .where(col == rid, Booking.status != "cancelled", Booking.blocked_to > lo, Booking.blocked_from < hi)
            .order_by(Booking.blocked_from))
    if exclude:
        stmt = stmt.where(Booking.id != exclude)
    return [Busy(*r) for r in (await db.execute(stmt)).all()]


def machine_plan(busy: list[Busy], start: datetime, minutes: int, field_village: int, depot: int | None,
                 tc: TravelCalc) -> tuple[datetime, int, int | None] | None:
    """Return (blocked_from, travel, from_village) if the machine can do [start, start+minutes) incl. travel, else None."""
    end = start + timedelta(minutes=minutes)
    day = start.astimezone(IST).date()
    prev = [b for b in busy if b.blocked_to <= start and b.start.astimezone(IST).date() == day]
    from_v = prev[-1].village_id if prev else depot
    travel = tc.minutes(from_v, field_village)
    bf = start - timedelta(minutes=travel)
    for b in busy:
        if b.blocked_from < end and bf < b.blocked_to:
            return None
        # the next job of that day must still be reachable after this one
        if b.start >= end and b.start.astimezone(IST).date() == day:
            if end + timedelta(minutes=tc.minutes(field_village, b.village_id)) > b.start:
                return None
    return bf, travel, from_v


def free(busy: list[Busy], bf: datetime, bt: datetime) -> bool:
    return all(not (b.blocked_from < bt and bf < b.blocked_to) for b in busy)


async def operator_away(db: AsyncSession, operator_id: int, bf: datetime, bt: datetime) -> bool:
    n = (await db.execute(select(func.count()).select_from(OperatorUnavailability).where(
        OperatorUnavailability.operator_id == operator_id, OperatorUnavailability.from_ts < bt,
        OperatorUnavailability.to_ts > bf))).scalar_one()
    return n > 0


async def validate_resources(db: AsyncSession, service: Service, machine_id: int, implement_id: int | None,
                             operator_id: int, actor: User, override_reason: str | None) -> tuple[Machine, Machine | None, User]:
    m = await db.get(Machine, machine_id)
    if m is None:
        raise AppError("not_found", 404)
    if m.type != service.machine_type:
        raise AppError("wrong_machine_type", 422)
    if m.status != "available":
        raise AppError("machine_not_available", 409)
    impl = None
    if service.implement_type:
        if not implement_id:
            raise AppError("wrong_machine_type", 422, details={"implement": service.implement_type})
        impl = await db.get(Machine, implement_id)
        if impl is None or impl.type != service.implement_type:
            raise AppError("wrong_machine_type", 422)
        if impl.status != "available":
            raise AppError("machine_not_available", 409)
    op = await db.get(User, operator_id)
    if op is None or op.role != "operator" or not op.active:
        raise AppError("validation_error", 422, details={"operator_id": "not an active operator"})
    for mm in [m, impl]:
        if mm and service_status(mm.engine_hours, mm.last_service_engine_hours, mm.service_interval_hours)[0] == "due":
            if actor.role != "owner" or not override_reason:
                raise AppError("service_overdue", 409, details={"machine": mm.code})
    return m, impl, op


async def plan_booking(db: AsyncSession, service: Service, field: Field, start: datetime, machine_id: int,
                       implement_id: int | None, operator_id: int, settings: dict, exclude: int | None = None,
                       acres: Decimal | None = None) -> Plan:
    tc = await load_travel(db, settings)
    minutes = job_minutes(service, acres or field.area_acres, settings)
    end = start + timedelta(minutes=minutes)
    lo, hi = start - timedelta(hours=14), end + timedelta(hours=14)
    mbusy = await busy_for(db, Booking.machine_id, machine_id, lo, hi, exclude)
    res = machine_plan(mbusy, start, minutes, field.village_id, settings.get("depot_village_id"), tc)
    if res is None:
        raise AppError("booking_clash", 409, details={"resource": "machine"})
    bf, travel, from_v = res
    if implement_id and not free(await busy_for(db, Booking.implement_id, implement_id, lo, hi, exclude), bf, end):
        raise AppError("booking_clash", 409, details={"resource": "implement"})
    if not free(await busy_for(db, Booking.operator_id, operator_id, lo, hi, exclude), bf, end):
        raise AppError("booking_clash", 409, details={"resource": "operator"})
    if await operator_away(db, operator_id, bf, end):
        raise AppError("operator_unavailable", 409)
    return Plan(start, end, bf, travel, from_v, machine_id, implement_id, operator_id)


async def discount_for(db: AsyncSession, farmer: Farmer, req: BookingRequest | None) -> Decimal:
    if req and req.group_booking_id:
        gb = await db.get(GroupBooking, req.group_booking_id)
        if gb:
            return gb.discount_pct
    if farmer.group_id:
        g = await db.get(FarmerGroup, farmer.group_id)
        if g and g.active:
            return g.discount_pct
    return Decimal(0)


async def check_queue_jump(db: AsyncSession, req: BookingRequest, start: datetime, actor: User,
                           override_reason: str | None) -> None:
    """FIFO: an earlier request for the same service that wants this day (or earlier / any day) must be served first."""
    day = start.astimezone(IST).date()
    earlier = (await db.execute(select(BookingRequest.id).where(
        BookingRequest.status == "new", BookingRequest.service_id == req.service_id, BookingRequest.id != req.id,
        or_(BookingRequest.queue_key < req.queue_key, and_(BookingRequest.queue_key == req.queue_key, BookingRequest.id < req.id)),
        or_(BookingRequest.preferred_date.is_(None), BookingRequest.preferred_date <= day),
    ).limit(1))).scalar_one_or_none()
    if earlier and (actor.role != "owner" or not override_reason):
        raise AppError("queue_jump", 409, details={"earlier_request_id": earlier},
                       message_en="Queue jump: an earlier request for this service is still waiting. Only the owner can override with a reason.",
                       message_hi="कतार तोड़ना: इस सेवा का पहले का अनुरोध अभी बाकी है। केवल मालिक कारण सहित बदल सकते हैं।")


def ist_text(dt: datetime) -> tuple[str, str]:
    d = dt.astimezone(IST)
    return d.strftime("%d-%m-%Y"), d.strftime("%I:%M %p").lstrip("0")


async def sms_booking(db: AsyncSession, b: Booking, template: str) -> None:
    farmer = await db.get(Farmer, b.farmer_id)
    service = await db.get(Service, b.service_id)
    machine = await db.get(Machine, b.machine_id)
    op = await db.get(User, b.operator_id)
    if not farmer:
        return
    d, t = ist_text(b.scheduled_start)
    lang = farmer.preferred_language
    await messaging.queue_sms(db, farmer, template, {
        "service": service.name_hi if lang == "hi" else service.name_en, "date": d, "time": t,
        "machine": machine.code, "operator": op.name, "operator_phone": op.phone,
        "link": messaging.status_link(farmer.status_token)}, "booking", b.id)


async def create_booking(db: AsyncSession, req: BookingRequest, start: datetime, machine_id: int,
                         implement_id: int | None, operator_id: int, actor: User, override_reason: str | None,
                         check_queue: bool = True) -> Booking:
    if req.status != "new" or not (req.farmer_id and req.field_id and req.service_id):
        raise AppError("invalid_state", 409)
    service = await db.get(Service, req.service_id)
    field = await db.get(Field, req.field_id)
    farmer = await db.get(Farmer, req.farmer_id)
    if service.unit == "day":
        raise AppError("invalid_state", 422)
    settings = await all_settings(db)
    if check_queue:
        await check_queue_jump(db, req, start, actor, override_reason)
    await validate_resources(db, service, machine_id, implement_id, operator_id, actor, override_reason)
    p = await plan_booking(db, service, field, start, machine_id, implement_id, operator_id, settings)
    b = Booking(request_id=req.id, farmer_id=farmer.id, field_id=field.id, service_id=service.id, machine_id=machine_id,
                implement_id=implement_id, operator_id=operator_id, crop=req.crop, scheduled_start=p.start,
                scheduled_end=p.end, blocked_from=p.blocked_from, blocked_to=p.end, travel_minutes=p.travel_minutes,
                travel_from_village_id=p.travel_from_village_id, est_acres=field.area_acres, rate=service.rate,
                discount_pct=await discount_for(db, farmer, req), status="scheduled", override_reason=override_reason,
                created_by=actor.id)
    db.add(b)
    await db.flush()  # exclusion constraints fire here → IntegrityError → 409
    req.status = "scheduled"
    if override_reason:
        await audit(db, actor.id, "booking.override", "booking", b.id, reason=override_reason)
    await sms_booking(db, b, "booking_confirmed")
    return b


async def move_booking(db: AsyncSession, b: Booking, start: datetime, machine_id: int | None, implement_id: int | None,
                       operator_id: int | None, actor: User, reason: str, notify: bool = True) -> Booking:
    if b.status not in ("scheduled", "delayed"):
        raise AppError("invalid_state", 409)
    service = await db.get(Service, b.service_id)
    field = await db.get(Field, b.field_id)
    settings = await all_settings(db)
    mid = machine_id or b.machine_id
    iid = implement_id if implement_id is not None else b.implement_id
    oid = operator_id or b.operator_id
    await validate_resources(db, service, mid, iid, oid, actor, reason if actor.role == "owner" else None)
    p = await plan_booking(db, service, field, start, mid, iid, oid, settings, exclude=b.id, acres=b.est_acres)
    old = b.scheduled_start
    b.scheduled_start, b.scheduled_end, b.blocked_from, b.blocked_to = p.start, p.end, p.blocked_from, p.end
    b.travel_minutes, b.travel_from_village_id = p.travel_minutes, p.travel_from_village_id
    b.machine_id, b.implement_id, b.operator_id = mid, iid, oid
    b.status, b.delay_reason = "scheduled", None
    await db.flush()
    await audit(db, actor.id, "booking.reschedule", "booking", b.id, reason=reason,
                data={"from": old.isoformat(), "to": p.start.isoformat(), "machine_id": mid, "operator_id": oid})
    if notify:
        await sms_booking(db, b, "rescheduled")
    return b


async def suggest(db: AsyncSession, req: BookingRequest, from_day: date | None = None, days: int = 14,
                  exclude_machine: int | None = None, after: datetime | None = None) -> Plan | None:
    """Earliest feasible slot for a request across machines, implements and operators (incl. travel & leave)."""
    service = await db.get(Service, req.service_id)
    field = await db.get(Field, req.field_id)
    settings = await all_settings(db)
    tc = await load_travel(db, settings)
    minutes = job_minutes(service, field.area_acres, settings)
    today = datetime.now(IST).date()
    d0 = max(from_day or req.preferred_date or today, today)
    lo = datetime.combine(d0, time(0), IST) - timedelta(hours=14)
    hi = datetime.combine(d0 + timedelta(days=days), time(0), IST)

    def ok_state(m: Machine) -> bool:
        return m.status == "available" and service_status(m.engine_hours, m.last_service_engine_hours,
                                                          m.service_interval_hours)[0] != "due"

    machines = [m for m in (await db.execute(select(Machine).where(Machine.type == service.machine_type)
                                             .order_by(Machine.code))).scalars().all() if ok_state(m) and m.id != exclude_machine]
    impls = []
    if service.implement_type:
        impls = [m for m in (await db.execute(select(Machine).where(Machine.type == service.implement_type)
                                              .order_by(Machine.code))).scalars().all() if ok_state(m)]
        if not impls:
            return None
    ops = (await db.execute(select(User).where(User.role == "operator", User.active.is_(True)).order_by(User.id))).scalars().all()
    if not machines or not ops:
        return None

    async def load(col, ids):
        return {i: await busy_for(db, col, i, lo, hi, None) for i in ids}

    mb = await load(Booking.machine_id, [m.id for m in machines])
    ib = await load(Booking.implement_id, [m.id for m in impls])
    ob = await load(Booking.operator_id, [o.id for o in ops])
    leave = (await db.execute(select(OperatorUnavailability).where(
        OperatorUnavailability.to_ts > lo, OperatorUnavailability.from_ts < hi))).scalars().all()
    away: dict[int, list] = {}
    for u in leave:
        away.setdefault(u.operator_id, []).append((u.from_ts, u.to_ts))
    now = now_utc()
    for i in range(days):
        d = d0 + timedelta(days=i)
        ws, we = day_bounds(d, settings)
        win_s, win_e = ws, we
        if req.time_window == "morning":
            win_e = min(we, datetime.combine(d, time(12), IST))
        elif req.time_window == "afternoon":
            win_s = max(ws, datetime.combine(d, time(12), IST))
        t = win_s
        while t + timedelta(minutes=minutes) <= we and t <= win_e:
            if t > now + timedelta(minutes=30) and (after is None or t >= after):
                for m in machines:
                    res = machine_plan(mb[m.id], t, minutes, field.village_id, settings.get("depot_village_id"), tc)
                    if not res:
                        continue
                    bf, travel, from_v = res
                    end = t + timedelta(minutes=minutes)
                    impl = next((x for x in impls if free(ib[x.id], bf, end)), None) if impls else None
                    if impls and impl is None:
                        continue
                    op = next((o for o in ops if free(ob[o.id], bf, end)
                               and not any(a < end and bf < b for a, b in away.get(o.id, []))), None)
                    if op is None:
                        continue
                    return Plan(t, end, bf, travel, from_v, m.id, impl.id if impl else None, op.id)
            t += SLOT_STEP
    return None
