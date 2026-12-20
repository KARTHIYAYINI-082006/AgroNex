from datetime import date, datetime, time, timedelta
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Booking, Farmer, JobLog, Machine, Notification, Service, User, Village
from app.models import Field as FieldM
from app.schemas import ORM
from app.security import OPERATOR, STAFF, client_ip, otp_limiter
from app.services import messaging, storage
from app.services.calc import IST, now_utc
from app.services.common import get_or_404, require_reason
from app.services.jobs import bump_engine_hours, compute_bill, confirm, send_otp, verify_otp

router = APIRouter(tags=["operator jobs"])


class JobLogOut(ORM):
    id: int
    booking_id: int
    status: str
    started_at: datetime
    meter_start: Decimal
    ended_at: datetime | None
    meter_end: Decimal | None
    acres_covered: Decimal | None
    stuck_minutes: int
    stuck_reason: str | None
    photo_url: str | None
    notes: str | None
    acre_mismatch: bool
    billable_qty: Decimal | None
    amount: Decimal | None
    otp_expires_at: datetime | None
    otp_attempts: int
    otp_sent_count: int
    confirmed_at: datetime | None
    confirmed_via: str | None
    staff_confirm_reason: str | None


class OpJob(BaseModel):
    booking_id: int
    status: str
    scheduled_start: datetime
    scheduled_end: datetime
    travel_minutes: int
    farmer_name: str
    farmer_phone: str | None
    farmer_language: str
    village_en: str
    village_hi: str
    field_name: str
    field_acres: Decimal
    original_value: Decimal
    original_unit: str
    service_code: str
    service_en: str
    service_hi: str
    unit: str
    rate: Decimal
    discount_pct: Decimal
    machine_id: int
    machine_code: str
    machine_engine_hours: Decimal
    implement_code: str | None
    crop: str | None
    job: JobLogOut | None
    # What happened to the latest OTP SMS: demo (stored only) | queued (sending) | sent | failed
    otp_delivery: str | None = None
    otp_error: str | None = None


class StartIn(BaseModel):
    meter_start: Decimal = Field(ge=0, le=100000)


class OtpIn(BaseModel):
    otp: str = Field(pattern=r"^\d{4}$")


class StaffConfirmIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


async def op_job(db: AsyncSession, b: Booking) -> OpJob:
    f = await db.get(Farmer, b.farmer_id)
    fl = await db.get(FieldM, b.field_id)
    v = await db.get(Village, fl.village_id)
    s = await db.get(Service, b.service_id)
    m = await db.get(Machine, b.machine_id)
    impl = await db.get(Machine, b.implement_id) if b.implement_id else None
    job = (await db.execute(select(JobLog).where(JobLog.booking_id == b.id))).scalar_one_or_none()
    sms = (await db.execute(
        select(Notification.status, Notification.error)
        .where(Notification.entity_type == "job_log", Notification.entity_id == job.id, Notification.template == "otp")
        .order_by(Notification.id.desc()).limit(1)
    )).first() if job else None
    return OpJob(otp_delivery=sms.status if sms else None, otp_error=sms.error if sms else None,
                 booking_id=b.id, status=b.status, scheduled_start=b.scheduled_start, scheduled_end=b.scheduled_end,
                 travel_minutes=b.travel_minutes, farmer_name=f.name, farmer_phone=f.phone, farmer_language=f.preferred_language,
                 village_en=v.name_en, village_hi=v.name_hi, field_name=fl.name, field_acres=fl.area_acres,
                 original_value=fl.original_value, original_unit=fl.original_unit, service_code=s.code,
                 service_en=s.name_en, service_hi=s.name_hi, unit=s.unit, rate=b.rate, discount_pct=b.discount_pct,
                 machine_id=m.id, machine_code=m.code, machine_engine_hours=m.engine_hours,
                 implement_code=impl.code if impl else None, crop=b.crop,
                 job=JobLogOut.model_validate(job) if job else None)


async def own_booking(db: AsyncSession, bid: int, me: User) -> Booking:
    b = await get_or_404(db, Booking, bid)
    if me.role == "operator" and b.operator_id != me.id:
        raise AppError("forbidden", 403)
    return b


async def job_of(db: AsyncSession, b: Booking) -> JobLog:
    j = (await db.execute(select(JobLog).where(JobLog.booking_id == b.id))).scalar_one_or_none()
    if j is None:
        raise AppError("invalid_state", 409)
    return j


@router.get("/op/jobs", response_model=list[OpJob])
async def my_jobs(day: date | None = None, me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    """Today's jobs (plus anything still open) for the logged-in operator."""
    d = day or datetime.now(IST).date()
    s = datetime.combine(d, time(0), IST)
    stmt = select(Booking).where(Booking.status != "cancelled", or_(
        Booking.scheduled_start.between(s, s + timedelta(days=1)),
        Booking.status.in_(("in_progress",)),
    )).order_by(Booking.scheduled_start)
    if me.role == "operator":
        stmt = stmt.where(Booking.operator_id == me.id)
    rows = (await db.execute(stmt.limit(50))).scalars().all()
    return [await op_job(db, b) for b in rows]


@router.get("/op/jobs/{bid}", response_model=OpJob)
async def job_detail(bid: int, me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    return await op_job(db, await own_booking(db, bid, me))


@router.post("/op/jobs/{bid}/start", response_model=OpJob)
async def start_job(bid: int, body: StartIn, me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    b = await own_booking(db, bid, me)
    if b.status not in ("scheduled", "delayed"):
        raise AppError("invalid_state", 409)
    m = await db.get(Machine, b.machine_id)
    if m.status != "available":
        raise AppError("machine_not_available", 409)
    db.add(JobLog(booking_id=b.id, operator_id=b.operator_id, machine_id=b.machine_id, status="started",
                  started_at=now_utc(), meter_start=body.meter_start))
    b.status = "in_progress"
    await bump_engine_hours(db, b.machine_id, body.meter_start)
    await db.commit()
    return await op_job(db, b)


@router.post("/op/jobs/{bid}/end", response_model=OpJob)
async def end_job(bid: int, bg: BackgroundTasks, meter_end: Decimal = Form(...), acres_covered: Decimal | None = Form(None),
                  stuck_minutes: int = Form(0), stuck_reason: str | None = Form(None), notes: str | None = Form(None),
                  photo: UploadFile = File(...), me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    """End meter, area covered, stuck time and finished-field photo. The bill follows what is recorded."""
    b = await own_booking(db, bid, me)
    j = await job_of(db, b)
    if j.status != "started":
        raise AppError("invalid_state", 409)
    if meter_end < j.meter_start:
        raise AppError("meter_invalid", 422)
    service = await db.get(Service, b.service_id)
    if service.unit == "acre" and (acres_covered is None or acres_covered <= 0):
        raise AppError("validation_error", 422, details={"acres_covered": "required"})
    if stuck_minutes < 0 or stuck_minutes > int((meter_end - j.meter_start) * 60) + 1:
        raise AppError("validation_error", 422, details={"stuck_minutes": "out of range"})
    j.photo_url = await storage.upload_file(photo, "image", "field-photos")
    j.meter_end, j.acres_covered, j.ended_at = meter_end, acres_covered, now_utc()
    j.stuck_minutes, j.stuck_reason, j.notes = stuck_minutes, stuck_reason, notes
    if service.unit == "hour" and acres_covered is None:
        j.acres_covered = None
    await compute_bill(db, j, b)
    j.status = "ended"
    await bump_engine_hours(db, b.machine_id, meter_end)
    await db.flush()
    farmer = await db.get(Farmer, b.farmer_id)
    if farmer.phone:
        await send_otp(db, j, b)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await op_job(db, b)


@router.post("/op/jobs/{bid}/otp/send", response_model=OpJob)
async def resend_otp(bid: int, bg: BackgroundTasks, me: User = Depends(OPERATOR), db: AsyncSession = Depends(get_db)):
    b = await own_booking(db, bid, me)
    j = await job_of(db, b)
    if j.status != "ended":
        raise AppError("invalid_state", 409)
    if j.otp_sent_count >= 6:
        raise AppError("rate_limited", 429)
    await send_otp(db, j, b)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await op_job(db, b)


@router.post("/op/jobs/{bid}/otp/verify", response_model=OpJob)
async def verify(bid: int, body: OtpIn, request: Request, bg: BackgroundTasks, me: User = Depends(OPERATOR),
                 db: AsyncSession = Depends(get_db)):
    otp_limiter.check(f"otp:{client_ip(request)}:{bid}")
    b = await own_booking(db, bid, me)
    j = await job_of(db, b)
    if j.status != "ended":
        raise AppError("invalid_state", 409)
    res = verify_otp(j, body.otp)
    if res != "ok":
        if res == "invalid":
            j.otp_attempts += 1
            await db.commit()
        raise AppError({"invalid": "otp_invalid", "expired": "otp_expired", "locked": "otp_locked"}[res], 422,
                       details={"attempts_left": max(0, 5 - j.otp_attempts)})
    await confirm(db, j, b, "farmer_otp", me)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await op_job(db, b)


@router.post("/jobs/{bid}/staff-confirm", response_model=OpJob)
async def staff_confirm(bid: int, body: StaffConfirmIn, bg: BackgroundTasks, me: User = Depends(STAFF),
                        db: AsyncSession = Depends(get_db)):
    """Fallback when the farmer has no phone: staff confirms with a reason (audited)."""
    b = await get_or_404(db, Booking, bid)
    j = await job_of(db, b)
    if j.status != "ended":
        raise AppError("invalid_state", 409)
    await confirm(db, j, b, "staff", me, require_reason(body.reason))
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await op_job(db, b)


@router.get("/jobs", response_model=list[OpJob])
async def jobs_waiting(status: str = "ended", _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Jobs by job-log status, e.g. 'ended' = waiting for farmer confirmation."""
    rows = (await db.execute(select(Booking).join(JobLog, JobLog.booking_id == Booking.id)
                             .where(JobLog.status == status).order_by(JobLog.ended_at.desc()).limit(100))).scalars().all()
    return [await op_job(db, b) for b in rows]
