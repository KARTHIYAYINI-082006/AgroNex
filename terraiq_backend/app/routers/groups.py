from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import (
    Booking,
    BookingRequest,
    Farmer,
    FarmerGroup,
    Field,
    GroupBooking,
    GroupBookingMember,
    Service,
    User,
)
from app.schemas.booking import GroupBookingIn, GroupBookingOut, GroupMemberOut
from app.schemas.ops import RequestIn
from app.security import STAFF
from app.services import messaging
from app.services.calc import now_utc
from app.services.common import get_or_404
from app.services.requests import create_request
from app.services.scheduling import create_booking, suggest

router = APIRouter(tags=["group bookings"])


async def group_out(db: AsyncSession, gb: GroupBooking) -> GroupBookingOut:
    g = await db.get(FarmerGroup, gb.group_id)
    rows = (await db.execute(
        select(GroupBookingMember, Farmer.name, Field.name, Field.area_acres, BookingRequest.status)
        .join(Farmer, Farmer.id == GroupBookingMember.farmer_id).join(Field, Field.id == GroupBookingMember.field_id)
        .outerjoin(BookingRequest, BookingRequest.id == GroupBookingMember.request_id)
        .where(GroupBookingMember.group_booking_id == gb.id).order_by(GroupBookingMember.id))).all()
    req_ids = [m.request_id for m, *_ in rows if m.request_id]
    bk = {b.request_id: b for b in (await db.execute(select(Booking).where(
        Booking.request_id.in_(req_ids), Booking.status != "cancelled"))).scalars().all()} if req_ids else {}
    members = [GroupMemberOut(farmer_id=m.farmer_id, farmer_name=fn, field_id=m.field_id, field_name=fln, acres=ac,
                              request_id=m.request_id, request_status=st, booking_id=bk[m.request_id].id if m.request_id in bk else None,
                              booking_start=bk[m.request_id].scheduled_start if m.request_id in bk else None)
               for m, fn, fln, ac, st in rows]
    return GroupBookingOut(id=gb.id, group_id=gb.group_id, group_name=g.name if g else "", service_id=gb.service_id,
                           preferred_date=gb.preferred_date, discount_pct=gb.discount_pct, notes=gb.notes,
                           created_at=gb.created_at, members=members)


@router.get("/group-bookings", response_model=list[GroupBookingOut])
async def list_group_bookings(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(GroupBooking).order_by(GroupBooking.id.desc()).limit(50))).scalars().all()
    return [await group_out(db, gb) for gb in rows]


@router.post("/group-bookings", response_model=GroupBookingOut, status_code=201)
async def create_group_booking(body: GroupBookingIn, bg: BackgroundTasks, me: User = Depends(STAFF),
                               db: AsyncSession = Depends(get_db)):
    """Sarpanch books for many families at once: one group request, each family still gets its own job and bill."""
    g = await get_or_404(db, FarmerGroup, body.group_id)
    await get_or_404(db, Service, body.service_id)
    gb = GroupBooking(group_id=g.id, service_id=body.service_id, preferred_date=body.preferred_date,
                      discount_pct=g.discount_pct, notes=body.notes, created_by=me.id)
    db.add(gb)
    await db.flush()
    received = now_utc()
    for m in body.members:
        farmer = await get_or_404(db, Farmer, m.farmer_id)
        field = await get_or_404(db, Field, m.field_id)
        if field.farmer_id != farmer.id:
            raise AppError("validation_error", 422, details={"field_id": m.field_id})
        phone = farmer.phone or g.leader_phone
        if not phone:
            raise AppError("no_phone", 422, details={"farmer_id": farmer.id})
        r = await create_request(db, RequestIn(phone=phone, source="group", farmer_id=farmer.id, field_id=field.id,
                                               service_id=body.service_id, crop=body.crop,
                                               preferred_date=body.preferred_date, notes=f"Group: {g.name}"), me.id)
        r.group_booking_id, r.received_at, r.queue_key = gb.id, received, received
        db.add(GroupBookingMember(group_booking_id=gb.id, farmer_id=farmer.id, field_id=field.id, request_id=r.id))
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await group_out(db, gb)


@router.post("/group-bookings/{gid}/schedule-all", response_model=GroupBookingOut)
async def schedule_all(gid: int, bg: BackgroundTasks, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Book every unscheduled family of the group at the earliest feasible slots, one after another."""
    gb = await get_or_404(db, GroupBooking, gid)
    reqs = (await db.execute(select(BookingRequest).where(BookingRequest.group_booking_id == gid,
                                                          BookingRequest.status == "new").order_by(BookingRequest.id))).scalars().all()
    for r in reqs:
        p = await suggest(db, r, gb.preferred_date)
        if p is None:
            break
        await create_booking(db, r, p.start, p.machine_id, p.implement_id, p.operator_id, me, None)
        await db.flush()
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return await group_out(db, gb)
