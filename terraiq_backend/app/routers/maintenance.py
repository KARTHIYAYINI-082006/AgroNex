from datetime import datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Breakdown, Machine, MaintenancePart, MaintenanceRecord, SparePart, User
from app.routers.masters import machine_out
from app.schemas import ORM, MachineOut, Page
from app.security import MECHANIC, OWNER
from app.services import messaging
from app.services.calc import now_utc, today_ist
from app.services.common import audit, get_or_404, paginate

router = APIRouter(tags=["maintenance"])


class PartIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    part_no: str = Field(min_length=1, max_length=60)
    machine_type: Literal["tractor", "seed_drill", "harvester", "straw_reaper", "tool"]
    qty: int = Field(ge=0)
    min_qty: int = Field(ge=0)
    unit_cost: Decimal = Field(ge=0)


class PartOut(ORM, PartIn):
    id: int
    low: bool = False


class RestockIn(BaseModel):
    qty: int = Field(gt=0, le=10000)
    unit_cost: Decimal | None = Field(default=None, ge=0)


class UsedPart(BaseModel):
    part_id: int
    qty: int = Field(gt=0, le=1000)


class RecordIn(BaseModel):
    machine_id: int
    kind: Literal["service", "repair"]
    description: str = Field(min_length=3, max_length=2000)
    engine_hours_at: Decimal | None = Field(default=None, ge=0)
    labour_cost: Decimal = Field(default=Decimal(0), ge=0)
    parts: list[UsedPart] = []
    breakdown_id: int | None = None


class RecordOut(ORM):
    id: int
    machine_id: int
    breakdown_id: int | None
    kind: str
    description: str
    engine_hours_at: Decimal
    labour_cost: Decimal
    parts_cost: Decimal
    total_cost: Decimal
    performed_by: int | None
    performed_at: datetime
    parts: list[dict] = []


def part_out(p: SparePart) -> PartOut:
    o = PartOut.model_validate(p)
    o.low = p.qty < p.min_qty
    return o


@router.get("/spare-parts", response_model=list[PartOut])
async def parts(low_only: bool = False, machine_type: str | None = None, _: User = Depends(MECHANIC),
                db: AsyncSession = Depends(get_db)):
    stmt = select(SparePart).order_by(SparePart.machine_type, SparePart.name)
    if machine_type:
        stmt = stmt.where(SparePart.machine_type == machine_type)
    if low_only:
        stmt = stmt.where(SparePart.qty < SparePart.min_qty)
    return [part_out(p) for p in (await db.execute(stmt)).scalars().all()]


@router.post("/spare-parts", response_model=PartOut, status_code=201)
async def add_part(body: PartIn, me: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    p = SparePart(**body.model_dump())
    db.add(p)
    await db.commit()
    return part_out(p)


@router.put("/spare-parts/{pid}", response_model=PartOut)
async def edit_part(pid: int, body: PartIn, me: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    p = await get_or_404(db, SparePart, pid)
    if p.qty != body.qty or p.unit_cost != body.unit_cost:
        await audit(db, me.id, "part.adjust", "spare_part", pid,
                    data={"qty": [p.qty, body.qty], "unit_cost": [str(p.unit_cost), str(body.unit_cost)]})
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    await db.commit()
    return part_out(p)


@router.post("/spare-parts/{pid}/restock", response_model=PartOut)
async def restock(pid: int, body: RestockIn, me: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    p = await get_or_404(db, SparePart, pid)
    p.qty += body.qty
    if body.unit_cost is not None:
        p.unit_cost = body.unit_cost
    await audit(db, me.id, "part.restock", "spare_part", pid, data={"qty": body.qty, "unit_cost": str(p.unit_cost)})
    await db.commit()
    return part_out(p)


@router.get("/maintenance/service-due", response_model=list[MachineOut])
async def service_due(_: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    """Machines due (≥ interval) or due soon (≥ 90 %) by engine hours, most overdue first."""
    ms = [machine_out(m) for m in (await db.execute(select(Machine).where(Machine.status != "retired"))).scalars().all()]
    ms = [m for m in ms if m.service_state != "ok" and m.type in ("tractor", "harvester")]
    return sorted(ms, key=lambda m: -(m.hours_since_service or 0) / m.service_interval_hours)


@router.get("/maintenance/checklist")
async def checklist(_: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)) -> dict:
    """Pre-season checklist (Kharif / Rabi): parts below minimum + machines whose service is due or due soon."""
    low = [part_out(p).model_dump(mode="json") for p in (await db.execute(
        select(SparePart).where(SparePart.qty < SparePart.min_qty).order_by(SparePart.machine_type))).scalars().all()]
    for x in low:
        x["shortfall"] = x["min_qty"] - x["qty"]
        x["cost_to_restock"] = str(Decimal(x["unit_cost"]) * x["shortfall"])
    machines = [m.model_dump(mode="json") for m in await service_due(_, db)]
    month = today_ist().month
    return {"next_season": "kharif" if month in (3, 4, 5, 6) else "rabi", "parts": low, "machines": machines}


@router.get("/maintenance/records", response_model=Page[RecordOut])
async def records(machine_id: int | None = None, page: int = 1, page_size: int = Query(30, le=200),
                  _: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    stmt = select(MaintenanceRecord).order_by(MaintenanceRecord.performed_at.desc())
    if machine_id:
        stmt = stmt.where(MaintenanceRecord.machine_id == machine_id)
    p = await paginate(db, stmt, page, page_size)
    ids = [r.id for r in p["items"]]
    used = (await db.execute(select(MaintenancePart, SparePart.name).join(SparePart, SparePart.id == MaintenancePart.part_id)
                             .where(MaintenancePart.record_id.in_(ids or [0])))).all()
    out = []
    for r in p["items"]:
        o = RecordOut.model_validate(r)
        o.parts = [{"name": n, "qty": mp.qty, "unit_cost": str(mp.unit_cost)} for mp, n in used if mp.record_id == r.id]
        out.append(o)
    p["items"] = out
    return p


@router.post("/maintenance/records", response_model=RecordOut, status_code=201)
async def log_work(body: RecordIn, bg: BackgroundTasks, me: User = Depends(MECHANIC), db: AsyncSession = Depends(get_db)):
    """Service or repair with parts (stock is decremented) and cost. Fixing a breakdown makes the machine available."""
    m = await get_or_404(db, Machine, body.machine_id)
    hours = body.engine_hours_at if body.engine_hours_at is not None else m.engine_hours
    rec = MaintenanceRecord(machine_id=m.id, breakdown_id=body.breakdown_id, kind=body.kind, description=body.description,
                            engine_hours_at=hours, labour_cost=body.labour_cost, performed_by=me.id, performed_at=now_utc())
    db.add(rec)
    await db.flush()
    parts_cost = Decimal(0)
    low_now = []
    for u in body.parts:
        p = (await db.execute(select(SparePart).where(SparePart.id == u.part_id).with_for_update())).scalar_one_or_none()
        if p is None:
            raise AppError("not_found", 404)
        if p.qty < u.qty:
            raise AppError("insufficient_stock", 409, details={"part": p.name, "in_stock": p.qty})
        p.qty -= u.qty
        db.add(MaintenancePart(record_id=rec.id, part_id=p.id, qty=u.qty, unit_cost=p.unit_cost))
        parts_cost += p.unit_cost * u.qty
        if p.qty < p.min_qty:
            low_now.append(p)
    rec.parts_cost, rec.total_cost = parts_cost, parts_cost + body.labour_cost
    if hours > m.engine_hours:
        m.engine_hours = hours
    if body.kind == "service":
        m.last_service_engine_hours, m.last_service_date = hours, today_ist()
    if body.breakdown_id:
        bd = await get_or_404(db, Breakdown, body.breakdown_id)
        if bd.machine_id != m.id:
            raise AppError("validation_error", 422)
        bd.status, bd.fixed_at, bd.mechanic_id = "fixed", now_utc(), bd.mechanic_id or me.id
    if m.status in ("breakdown", "maintenance"):
        open_bd = (await db.execute(select(Breakdown.id).where(Breakdown.machine_id == m.id, Breakdown.status != "fixed",
                                                               Breakdown.id != (body.breakdown_id or 0)))).first()
        if not open_bd:
            m.status = "available"
    for p in low_now:
        await messaging.notify_users(db, ("owner", "staff", "mechanic"), "low_stock", f"Low stock: {p.name}",
                                     f"Low stock: {p.name} ({p.part_no}) — {p.qty} left, minimum {p.min_qty}.",
                                     f"कम स्टॉक: {p.name} ({p.part_no}) — {p.qty} बचे, न्यूनतम {p.min_qty}।",
                                     "spare_part", p.id, sms=False, email=True)
    await db.commit()
    bg.add_task(messaging.dispatch_queued)
    o = RecordOut.model_validate(rec)
    return o


@router.delete("/spare-parts/{pid}")
async def delete_part(pid: int, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    p = await get_or_404(db, SparePart, pid)
    used = (await db.execute(select(MaintenancePart.id).where(MaintenancePart.part_id == pid))).first()
    if used:
        raise AppError("conflict", 409)
    await audit(db, me.id, "part.delete", "spare_part", pid, data={"name": p.name})
    await db.delete(p)
    await db.commit()
    return {"ok": True}
