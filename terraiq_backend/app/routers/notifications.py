"""Message outbox (every SMS / email / in-app alert) and the signed-in user's in-app alerts."""
from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Farmer, Notification, User
from app.schemas import ORM, Page
from app.security import ANY, STAFF
from app.services import messaging
from app.services.calc import now_utc
from app.services.common import get_or_404, paginate

router = APIRouter(tags=["notifications"])


class NotificationOut(ORM):
    id: int
    channel: str
    recipient: str
    template: str
    language: str
    subject: str | None
    body: str
    status: str
    error: str | None
    farmer_id: int | None
    user_id: int | None
    entity_type: str | None
    entity_id: int | None
    read_at: datetime | None
    sent_at: datetime | None
    created_at: datetime
    farmer_name: str | None = None


@router.get("/notifications", response_model=Page[NotificationOut])
async def outbox(channel: str | None = None, status: str | None = None, farmer_id: int | None = None, template: str | None = None,
                 q: str | None = None, page: int = 1, page_size: int = Query(50, le=200), _: User = Depends(STAFF),
                 db: AsyncSession = Depends(get_db)):
    stmt = select(Notification).where(Notification.channel != "in_app").order_by(Notification.id.desc())
    if channel:
        stmt = stmt.where(Notification.channel == channel)
    if status:
        stmt = stmt.where(Notification.status == status)
    if farmer_id:
        stmt = stmt.where(Notification.farmer_id == farmer_id)
    if template:
        stmt = stmt.where(Notification.template == template)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Notification.recipient.ilike(like), Notification.body.ilike(like)))
    res = await paginate(db, stmt, page, page_size)
    ids = {n.farmer_id for n in res["items"] if n.farmer_id}
    names = dict((await db.execute(select(Farmer.id, Farmer.name).where(Farmer.id.in_(ids or {0})))).all())
    res["items"] = [NotificationOut.model_validate(n).model_copy(update={"farmer_name": names.get(n.farmer_id)})
                    for n in res["items"]]
    return res


@router.get("/notifications/stats")
async def outbox_stats(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    rows = (await db.execute(select(Notification.channel, Notification.status, func.count(Notification.id))
                             .where(Notification.channel != "in_app").group_by(Notification.channel, Notification.status))).all()
    return {"items": [{"channel": c, "status": s, "count": n} for c, s, n in rows]}


@router.post("/notifications/{nid}/retry", response_model=NotificationOut)
async def retry(nid: int, bg: BackgroundTasks, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    n = await get_or_404(db, Notification, nid)
    if n.status != "failed":
        raise AppError("invalid_state", 409)
    n.status, n.error = "queued", None
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return n


@router.get("/me/alerts")
async def my_alerts(unread_only: bool = False, me: User = Depends(ANY), db: AsyncSession = Depends(get_db)) -> dict:
    stmt = select(Notification).where(Notification.channel == "in_app", Notification.user_id == me.id)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    rows = (await db.execute(stmt.order_by(Notification.id.desc()).limit(50))).scalars().all()
    unread = (await db.execute(select(func.count(Notification.id)).where(
        Notification.channel == "in_app", Notification.user_id == me.id, Notification.read_at.is_(None)))).scalar_one()
    return {"unread": unread, "items": [NotificationOut.model_validate(n).model_dump(mode="json") for n in rows]}


@router.post("/me/alerts/read")
async def read_all(me: User = Depends(ANY), db: AsyncSession = Depends(get_db)) -> dict:
    await db.execute(update(Notification).where(Notification.channel == "in_app", Notification.user_id == me.id,
                                                Notification.read_at.is_(None)).values(read_at=now_utc()))
    await db.commit()
    return {"ok": True}
