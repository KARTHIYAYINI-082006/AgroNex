from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError
from app.models import Booking, BookingRequest, Farmer, Field, JobLog, Machine, Service, User
from app.services import messaging
from app.services.calc import OTP_TTL, acre_mismatch, bill_job, check_otp, hash_otp, new_otp, now_utc, today_ist
from app.services.common import all_settings, audit


def _salt(job: JobLog) -> str:
    return f"job:{job.id}"


async def compute_bill(db: AsyncSession, job: JobLog, booking: Booking) -> None:
    service = await db.get(Service, booking.service_id)
    settings = await all_settings(db)
    b = bill_job(service.unit, booking.rate, job.meter_start, job.meter_end, job.acres_covered, job.stuck_minutes,
                 booking.discount_pct, bool(settings.get("bill_stuck_time")))
    job.billable_qty, job.amount = b.qty, b.amount
    field = await db.get(Field, booking.field_id)
    if job.acres_covered is not None:
        job.acre_mismatch = acre_mismatch(job.acres_covered, field.area_acres, settings.get("acre_mismatch_pct") or 15)


async def send_otp(db: AsyncSession, job: JobLog, booking: Booking) -> None:
    farmer = await db.get(Farmer, booking.farmer_id)
    if not farmer.phone:
        raise AppError("no_phone", 422)
    service = await db.get(Service, booking.service_id)
    otp = new_otp()
    job.otp_hash = hash_otp(otp, get_settings().JWT_SECRET, _salt(job))
    job.otp_expires_at = now_utc() + OTP_TTL
    job.otp_attempts = 0
    job.otp_sent_count += 1
    lang = farmer.preferred_language
    unit = {"hour": ("घंटे", "hrs"), "acre": ("एकड़", "acres")}[service.unit][0 if lang == "hi" else 1]
    await messaging.queue_sms(db, farmer, "otp", {
        "service": service.name_hi if lang == "hi" else service.name_en, "qty": f"{job.billable_qty} {unit}",
        "amount": f"{job.amount}", "otp": otp}, "job_log", job.id)


async def confirm(db: AsyncSession, job: JobLog, booking: Booking, via: str, actor: User, reason: str | None = None) -> None:
    job.status, job.confirmed_at, job.confirmed_via, job.confirmed_by = "confirmed", now_utc(), via, actor.id
    job.otp_hash = None
    if via == "staff":
        job.staff_confirm_reason = reason
        await audit(db, actor.id, "job.staff_confirm", "job_log", job.id, reason=reason)
    booking.status = "completed"
    await straw_reaper_followup(db, booking)


def verify_otp(job: JobLog, otp: str) -> str:
    return check_otp(otp, job.otp_hash, job.otp_expires_at, job.otp_attempts, get_settings().JWT_SECRET, _salt(job))


async def straw_reaper_followup(db: AsyncSession, booking: Booking) -> None:
    """Every harvest is followed by a straw-reaper suggestion (stubble burning costs Kisan Samman Nidhi + MSP)."""
    service = await db.get(Service, booking.service_id)
    if service.code != "harvester":
        return
    reaper = (await db.execute(select(Service).where(Service.code == "straw_reaper", Service.active.is_(True)))).scalar_one_or_none()
    if not reaper:
        return
    exists = (await db.execute(select(BookingRequest.id).where(
        BookingRequest.field_id == booking.field_id, BookingRequest.service_id == reaper.id,
        BookingRequest.status.in_(("new", "callback_pending", "scheduled"))))).first()
    if exists:
        return
    farmer = await db.get(Farmer, booking.farmer_id)
    field = await db.get(Field, booking.field_id)
    now = now_utc()
    r = BookingRequest(farmer_id=farmer.id, phone=farmer.phone or "", caller_name=farmer.name, village_id=field.village_id,
                       field_id=field.id, service_id=reaper.id, crop=booking.crop, preferred_date=today_ist() + timedelta(days=1),
                       source="auto_suggestion", status="new", received_at=now, queue_key=now,
                       notes=f"Auto: after harvest booking #{booking.id}")
    db.add(r)
    await db.flush()
    await messaging.queue_sms(db, farmer, "straw_reaper", {"link": messaging.status_link(farmer.status_token)},
                              "booking_request", r.id)


async def bump_engine_hours(db: AsyncSession, machine_id: int, reading: Decimal) -> None:
    m = await db.get(Machine, machine_id)
    if m and reading > m.engine_hours:
        m.engine_hours = reading
