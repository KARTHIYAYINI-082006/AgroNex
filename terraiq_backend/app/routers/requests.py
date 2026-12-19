from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import MESSAGES, AppError
from app.models import BookingRequest, Breakdown, Farmer, Field, Service, User, Village
from app.schemas import Page
from app.schemas.ops import MissedCallIn, ReasonIn, RequestIn, RequestOut, RequestUpdate, VoiceOut
from app.security import STAFF
from app.services import ai, messaging, storage
from app.services.calc import today_ist
from app.services.common import audit, get_or_404, paginate
from app.services.farmers import farmer_out, find_by_phone, queue_positions
from app.services.requests import create_request, update_request

router = APIRouter(tags=["requests"])


async def request_outs(db: AsyncSession, rows: list[BookingRequest]) -> list[RequestOut]:
    pos = await queue_positions(db)
    fids = {r.farmer_id for r in rows if r.farmer_id}
    flids = {r.field_id for r in rows if r.field_id}
    names = dict((await db.execute(select(Farmer.id, Farmer.name).where(Farmer.id.in_(fids)))).all()) if fids else {}
    acres = dict((await db.execute(select(Field.id, Field.area_acres).where(Field.id.in_(flids)))).all()) if flids else {}
    out = []
    for r in rows:
        o = RequestOut.model_validate(r)
        o.queue_position = pos.get(r.id)
        o.farmer_name = names.get(r.farmer_id) or r.caller_name
        o.field_acres = acres.get(r.field_id)
        out.append(o)
    return out


@router.get("/counters")
async def counters(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    open_req = (await db.execute(select(func.count()).select_from(BookingRequest)
                                 .where(BookingRequest.status.in_(("callback_pending", "new"))))).scalar_one()
    open_bd = (await db.execute(select(func.count()).select_from(Breakdown).where(Breakdown.status != "fixed"))).scalar_one()
    return {"open_requests": open_req, "open_breakdowns": open_bd}


@router.get("/requests", response_model=Page[RequestOut])
async def list_requests(status: str | None = None, source: str | None = None, service_id: int | None = None,
                        q: str | None = None, page: int = 1, page_size: int = Query(25, le=200),
                        _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    stmt = select(BookingRequest).order_by(BookingRequest.queue_key, BookingRequest.id)
    if status == "open":
        stmt = stmt.where(BookingRequest.status.in_(("callback_pending", "new")))
    elif status:
        stmt = stmt.where(BookingRequest.status == status)
    if source:
        stmt = stmt.where(BookingRequest.source == source)
    if service_id:
        stmt = stmt.where(BookingRequest.service_id == service_id)
    if q:
        stmt = stmt.outerjoin(Farmer, Farmer.id == BookingRequest.farmer_id).where(or_(
            BookingRequest.phone.ilike(f"%{q}%"), BookingRequest.caller_name.ilike(f"%{q}%"), Farmer.name.ilike(f"%{q}%")))
    if status in ("closed", "scheduled"):
        stmt = stmt.order_by(None).order_by(BookingRequest.received_at.desc())
    p = await paginate(db, stmt, page, page_size)
    p["items"] = await request_outs(db, list(p["items"]))
    return p


@router.get("/requests/{rid}", response_model=RequestOut)
async def get_request(rid: int, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    return (await request_outs(db, [await get_or_404(db, BookingRequest, rid)]))[0]


@router.post("/requests", response_model=RequestOut, status_code=201)
async def new_request(body: RequestIn, bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    r = await create_request(db, body, me.id)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return (await request_outs(db, [r]))[0]


@router.post("/requests/missed-call", response_model=RequestOut, status_code=201)
async def missed_call(body: MissedCallIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """A missed call is never lost: it becomes a callback_pending request until converted or closed with a reason."""
    r = await create_request(db, RequestIn(phone=body.phone, source="missed_call", caller_name=body.caller_name), me.id)
    await db.commit()
    return (await request_outs(db, [r]))[0]


@router.patch("/requests/{rid}", response_model=RequestOut)
async def edit_request(rid: int, body: RequestUpdate, bg: BackgroundTasks, me: User = Depends(STAFF),
                       db: AsyncSession = Depends(get_db)):
    r = await get_or_404(db, BookingRequest, rid)
    r = await update_request(db, r, body, r.phone)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return (await request_outs(db, [r]))[0]


@router.post("/requests/{rid}/close", response_model=RequestOut)
async def close_request(rid: int, body: ReasonIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    r = await get_or_404(db, BookingRequest, rid)
    if r.status not in ("callback_pending", "new"):
        raise AppError("invalid_state", 409)
    r.status, r.close_reason = "closed", body.reason
    await audit(db, me.id, "request.close", "booking_request", r.id, reason=body.reason)
    await db.commit()
    return (await request_outs(db, [r]))[0]


@router.post("/requests/voice", response_model=VoiceOut)
async def voice_note(file: UploadFile = File(...), _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Audio → Cloudinary → Groq Whisper → Groq LLM JSON → prefill. Never blocks the manual form."""
    data = await storage.read_checked(file, "audio")
    out = VoiceOut(audio_url=None, transcript=None, language=None, extraction=None)
    try:
        out.audio_url = await storage.upload_bytes(data, "voice-notes", file.filename)
    except AppError:
        out.error = {"code": "upload_failed", "message_en": MESSAGES["upload_failed"][0], "message_hi": MESSAGES["upload_failed"][1]}
    try:
        out.transcript, out.language = await ai.transcribe(data, file.filename or "voice.webm")
        ext = await ai.extract(out.transcript, today_ist())
        out.extraction = ext.model_dump(mode="json")
        if ext.phone:
            f = await find_by_phone(db, ext.phone)
            if f:
                out.matched_farmer = await farmer_out(db, f.id)
        if ext.village:
            name = ext.village.strip()
            v = (await db.execute(select(Village).where(or_(Village.name_en.ilike(name), Village.name_hi == name,
                                                            Village.name_en.ilike(f"%{name}%"))))).scalars().first()
            out.matched_village_id = v.id if v else None
        if ext.service:
            s = (await db.execute(select(Service).where(Service.code == ext.service))).scalar_one_or_none()
            out.matched_service_id = s.id if s else None
    except Exception:
        out.error = {"code": "ai_failed", "message_en": MESSAGES["ai_failed"][0], "message_hi": MESSAGES["ai_failed"][1]}
    return out
