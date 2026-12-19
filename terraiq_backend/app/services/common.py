from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.models import AuditLog, Setting

DEFAULT_SETTINGS: dict[str, Any] = {
    "business_name": "Dharti Agri Rentals",
    "business_phone": "",
    "business_address": "Indore, Madhya Pradesh",
    "owner_email": "",
    "depot_village_id": None,
    "hours_per_acre_rotavator": 1.0,
    "bill_stuck_time": False,
    "travel_speed_kmph": 25,
    "work_day_start": "06:00",
    "work_day_end": "19:00",
    "acre_mismatch_pct": 15,
    "diesel_flag_factor": 1.3,
    "dues_reminder_days": 7,
}


async def get_setting(db: AsyncSession, key: str) -> Any:
    row = await db.get(Setting, key)
    if row is not None:
        return row.value.get("v")
    return DEFAULT_SETTINGS.get(key)


async def all_settings(db: AsyncSession) -> dict[str, Any]:
    rows = (await db.execute(select(Setting))).scalars().all()
    out = dict(DEFAULT_SETTINGS)
    out.update({r.key: r.value.get("v") for r in rows})
    return out


async def set_setting(db: AsyncSession, key: str, value: Any) -> None:
    row = await db.get(Setting, key)
    if row is None:
        db.add(Setting(key=key, value={"v": value}))
    else:
        row.value = {"v": value}


async def audit(db: AsyncSession, actor_id: int | None, action: str, entity_type: str, entity_id: int | None,
                reason: str | None = None, data: dict | None = None) -> None:
    db.add(AuditLog(actor_id=actor_id, action=action, entity_type=entity_type, entity_id=entity_id,
                    reason=reason, data=data))


async def get_or_404(db: AsyncSession, model, obj_id: int):
    obj = await db.get(model, obj_id)
    if obj is None:
        raise AppError("not_found", 404)
    return obj


async def paginate(db: AsyncSession, stmt: Select, page: int, page_size: int, scalars: bool = True) -> dict:
    page = max(1, page)
    page_size = min(max(1, page_size), 200)
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    res = await db.execute(stmt.limit(page_size).offset((page - 1) * page_size))
    items = res.scalars().all() if scalars else res.all()
    return {"items": items, "total": total, "page": page, "page_size": page_size}


def require_reason(reason: str | None) -> str:
    if not reason or len(reason.strip()) < 3:
        raise AppError("reason_required", 422)
    return reason.strip()
