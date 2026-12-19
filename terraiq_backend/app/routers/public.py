"""Farmer-facing status page (no login): the secret link in every SMS, /s/{token}."""
from datetime import timedelta

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Booking, BookingRequest, Farmer, Field, Invoice, JobLog, Machine, Service, Village
from app.routers.billing import pdf_response
from app.security import RateLimiter, client_ip
from app.services.calc import money, now_utc
from app.services.common import all_settings
from app.services.farmers import queue_positions

router = APIRouter(tags=["public"])
public_limiter = RateLimiter(60, 60)


async def farmer_by_token(db: AsyncSession, token: str, request: Request) -> Farmer:
    public_limiter.check(client_ip(request))
    if len(token) < 16:
        raise AppError("not_found", 404)
    f = (await db.execute(select(Farmer).where(Farmer.status_token == token))).scalar_one_or_none()
    if f is None:
        raise AppError("not_found", 404)
    return f


@router.get("/public/status/{token}")
async def status(token: str, request: Request, db: AsyncSession = Depends(get_db)) -> dict:
    f = await farmer_by_token(db, token, request)
    s = await all_settings(db)
    services = {x.id: x for x in (await db.execute(select(Service))).scalars().all()}
    village = await db.get(Village, f.village_id)
    svc = lambda sid: {"code": services[sid].code, "name_en": services[sid].name_en, "name_hi": services[sid].name_hi,  # noqa: E731
                       "unit": services[sid].unit} if sid in services else None
    pos = await queue_positions(db)
    reqs = (await db.execute(select(BookingRequest).where(BookingRequest.farmer_id == f.id,
                                                          BookingRequest.status.in_(("new", "callback_pending")))
                             .order_by(BookingRequest.received_at))).scalars().all()
    waiting = {}
    for sid, n in ((r.service_id, 1) for r in (await db.execute(select(BookingRequest).where(BookingRequest.status == "new"))).scalars()):
        waiting[sid] = waiting.get(sid, 0) + n
    fields = {x.id: x for x in (await db.execute(select(Field).where(Field.farmer_id == f.id))).scalars().all()}
    bookings = (await db.execute(select(Booking, Machine).join(Machine, Machine.id == Booking.machine_id).where(
        Booking.farmer_id == f.id, Booking.status.in_(("scheduled", "in_progress", "delayed")),
        Booking.scheduled_end >= now_utc() - timedelta(hours=12)).order_by(Booking.scheduled_start))).all()
    done = (await db.execute(select(JobLog, Booking).join(Booking, Booking.id == JobLog.booking_id).where(
        Booking.farmer_id == f.id, JobLog.status.in_(("ended", "confirmed"))).order_by(JobLog.started_at.desc()).limit(10))).all()
    invs = (await db.execute(select(Invoice).where(Invoice.farmer_id == f.id, Invoice.status != "void")
                             .order_by(Invoice.issue_date.desc()).limit(20))).scalars().all()
    due = money(sum((i.total - i.amount_paid for i in invs if i.status in ("unpaid", "partial")), money(0)))
    return {
        "business": {"name": s.get("business_name"), "phone": s.get("business_phone")},
        "farmer": {"name": f.name, "village_en": village.name_en, "village_hi": village.name_hi, "language": f.preferred_language},
        "requests": [{"id": r.id, "service": svc(r.service_id), "preferred_date": r.preferred_date.isoformat() if r.preferred_date else None,
                      "status": r.status, "queue_position": pos.get(r.id), "queue_total": waiting.get(r.service_id, 0),
                      "received_at": r.received_at.isoformat()} for r in reqs],
        "bookings": [{"id": b.id, "service": svc(b.service_id), "start": b.scheduled_start.isoformat(),
                      "end": b.scheduled_end.isoformat(), "status": b.status, "delay_reason": b.delay_reason,
                      "machine": m.name, "field": fields[b.field_id].name if b.field_id in fields else None}
                     for b, m in bookings],
        "jobs": [{"id": j.id, "service": svc(b.service_id), "date": j.started_at.isoformat(), "qty": str(j.billable_qty or ""),
                  "amount": str(j.amount or ""), "status": j.status, "stuck_minutes": j.stuck_minutes} for j, b in done],
        "invoices": [{"id": i.id, "number": i.number, "date": i.issue_date.isoformat(), "total": str(i.total),
                      "paid": str(i.amount_paid), "balance": str(money(i.total - i.amount_paid)), "status": i.status} for i in invs],
        "total_due": str(due),
    }


@router.get("/public/status/{token}/invoices/{iid}/pdf")
async def public_pdf(token: str, iid: int, request: Request, db: AsyncSession = Depends(get_db)):
    f = await farmer_by_token(db, token, request)
    inv = await db.get(Invoice, iid)
    if inv is None or inv.farmer_id != f.id or inv.status == "void":
        raise AppError("not_found", 404)
    return await pdf_response(db, inv)
