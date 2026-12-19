from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.models import BookingRequest, Farmer, Field, Service
from app.schemas.ops import RequestIn, RequestUpdate
from app.services import messaging
from app.services.calc import now_utc
from app.services.farmers import add_field, find_by_phone, new_status_token, queue_positions


async def resolve_farmer(db: AsyncSession, phone: str, farmer_id: int | None, name: str | None,
                         village_id: int | None, lang: str) -> Farmer | None:
    if farmer_id:
        f = await db.get(Farmer, farmer_id)
        if f is None:
            raise AppError("not_found", 404)
        return f
    f = await find_by_phone(db, phone)
    if f is None and name and village_id:
        f = Farmer(name=name.strip(), phone=phone, village_id=village_id, preferred_language=lang,
                   status_token=new_status_token())
        db.add(f)
        await db.flush()
    return f


def _complete(r: BookingRequest) -> bool:
    return bool(r.farmer_id and r.field_id and r.service_id)


async def send_received_sms(db: AsyncSession, r: BookingRequest, farmer: Farmer) -> None:
    service = await db.get(Service, r.service_id) if r.service_id else None
    if not service:
        return
    await db.flush()
    pos = (await queue_positions(db)).get(r.id)
    lang = farmer.preferred_language
    await messaging.queue_sms(db, farmer, "request_received", {
        "service": service.name_hi if lang == "hi" else service.name_en, "position": pos or "-",
        "link": messaging.status_link(farmer.status_token)}, "booking_request", r.id)


async def create_request(db: AsyncSession, data: RequestIn, user_id: int | None, notify: bool = True) -> BookingRequest:
    farmer = None
    if data.source != "missed_call" or data.farmer_id:
        farmer = await resolve_farmer(db, data.phone, data.farmer_id, data.caller_name, data.village_id,
                                      data.preferred_language)
    else:
        farmer = await find_by_phone(db, data.phone)
    field_id = None
    if farmer and data.new_field:
        field_id = (await add_field(db, farmer, data.new_field)).id
    elif data.field_id:
        fl = await db.get(Field, data.field_id)
        if fl is None or (farmer and fl.farmer_id != farmer.id):
            raise AppError("validation_error", 422, details={"field_id": "does not belong to farmer"})
        field_id = fl.id
    now = now_utc()
    r = BookingRequest(
        farmer_id=farmer.id if farmer else None, phone=data.phone, caller_name=data.caller_name or (farmer.name if farmer else None),
        village_id=data.village_id or (farmer.village_id if farmer else None), field_id=field_id,
        service_id=data.service_id, crop=data.crop, preferred_date=data.preferred_date, time_window=data.time_window,
        source=data.source, received_at=now, queue_key=now, notes=data.notes, audio_url=data.audio_url,
        transcript=data.transcript, created_by=user_id, status="new",
    )
    if data.source == "missed_call" or not _complete(r):
        r.status = "callback_pending"
    db.add(r)
    await db.flush()
    if notify and r.status == "new" and farmer:
        await send_received_sms(db, r, farmer)
    return r


async def update_request(db: AsyncSession, r: BookingRequest, data: RequestUpdate, phone: str) -> BookingRequest:
    if r.status not in ("callback_pending", "new"):
        raise AppError("invalid_state", 409)
    d = data.model_dump(exclude_unset=True)
    farmer = await resolve_farmer(db, phone, d.get("farmer_id") or r.farmer_id, d.get("caller_name") or r.caller_name,
                                  d.get("village_id") or r.village_id, d.get("preferred_language") or "hi")
    if farmer:
        r.farmer_id = farmer.id
    for k in ("caller_name", "village_id", "service_id", "crop", "preferred_date", "time_window", "notes"):
        if k in d:
            setattr(r, k, d[k])
    if data.new_field and farmer:
        r.field_id = (await add_field(db, farmer, data.new_field)).id
    elif d.get("field_id"):
        fl = await db.get(Field, d["field_id"])
        if fl is None or (farmer and fl.farmer_id != farmer.id):
            raise AppError("validation_error", 422)
        r.field_id = fl.id
    was_pending = r.status == "callback_pending"
    if _complete(r):
        r.status = "new"  # queue_key is NOT reset: the farmer keeps his original place in the queue
    await db.flush()
    if was_pending and r.status == "new" and farmer:
        await send_received_sms(db, r, farmer)
    return r
