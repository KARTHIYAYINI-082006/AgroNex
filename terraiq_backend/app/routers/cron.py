import hmac

from fastapi import APIRouter, BackgroundTasks, Depends, Header
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_db
from app.errors import AppError
from app.models import CronRun, User
from app.security import OWNER
from app.services import messaging
from app.services.calc import today_ist
from app.services.common import audit
from app.services.cron import run_daily

router = APIRouter(tags=["cron"])


@router.post("/cron/daily")
async def cron_daily(bg: BackgroundTasks, x_cron_secret: str = Header(default=""), db: AsyncSession = Depends(get_db)) -> dict:
    """Called once a day by cron-job.org with header X-Cron-Secret. Safe to call repeatedly."""
    if not hmac.compare_digest(x_cron_secret.encode(), get_settings().CRON_SECRET.encode()):
        raise AppError("cron_forbidden", 403)
    out = await run_daily(db, today_ist())
    bg.add_task(messaging.dispatch_queued)
    return out


@router.post("/cron/run-now")
async def cron_run_now(bg: BackgroundTasks, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)) -> dict:
    out = await run_daily(db, today_ist())
    if not out["already_ran"]:
        await audit(db, me.id, "cron.run_now", "cron_run", None)
        await db.commit()
    bg.add_task(messaging.dispatch_queued)
    return out


@router.get("/cron/runs")
async def cron_runs(_: User = Depends(OWNER), db: AsyncSession = Depends(get_db)) -> list[dict]:
    rows = (await db.execute(select(CronRun).order_by(CronRun.run_date.desc()).limit(30))).scalars().all()
    return [{"run_date": r.run_date.isoformat(), "status": r.status, "summary": r.summary,
             "finished_at": r.finished_at.isoformat() if r.finished_at else None} for r in rows]
