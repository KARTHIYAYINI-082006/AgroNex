from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import AuditLog, FarmerGroup, Machine, Season, Service, Tool, User, Village, VillageTravel
from app.schemas import (
    AuditOut,
    GroupIn,
    GroupOut,
    MachineIn,
    MachineOut,
    MachineUpdate,
    Page,
    SeasonIn,
    SeasonOut,
    ServiceOut,
    ServiceUpdate,
    SettingsIn,
    ToolIn,
    ToolOut,
    ToolUpdate,
    TravelIn,
    TravelOut,
    VillageIn,
    VillageOut,
)
from app.security import ANY, OWNER, STAFF
from app.services.calc import service_status
from app.services.common import DEFAULT_SETTINGS, all_settings, audit, get_or_404, paginate, set_setting

router = APIRouter(tags=["masters"])


# ---------- villages ----------
@router.get("/villages", response_model=list[VillageOut])
async def villages(_: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Village).order_by(Village.name_en))).scalars().all()


@router.post("/villages", response_model=VillageOut, status_code=201)
async def create_village(body: VillageIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    v = Village(**body.model_dump())
    db.add(v)
    await db.commit()
    return v


@router.put("/villages/{vid}", response_model=VillageOut)
async def update_village(vid: int, body: VillageIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    v = await get_or_404(db, Village, vid)
    for k, val in body.model_dump().items():
        setattr(v, k, val)
    await db.commit()
    return v


@router.get("/village-travel", response_model=list[TravelOut])
async def travel_list(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(VillageTravel).order_by(VillageTravel.id))).scalars().all()


@router.post("/village-travel", response_model=TravelOut, status_code=201)
async def travel_upsert(body: TravelIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    if body.from_village_id == body.to_village_id:
        raise AppError("validation_error", 422)
    row = (await db.execute(select(VillageTravel).where(
        VillageTravel.from_village_id == body.from_village_id, VillageTravel.to_village_id == body.to_village_id
    ))).scalar_one_or_none()
    if row:
        row.minutes = body.minutes
    else:
        row = VillageTravel(**body.model_dump())
        db.add(row)
    await db.commit()
    return row


@router.delete("/village-travel/{tid}")
async def travel_delete(tid: int, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    row = await get_or_404(db, VillageTravel, tid)
    await audit(db, me.id, "travel.delete", "village_travel", tid)
    await db.delete(row)
    await db.commit()
    return {"ok": True}


# ---------- seasons ----------
@router.get("/seasons", response_model=list[SeasonOut])
async def seasons(_: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Season).order_by(Season.start_date.desc()))).scalars().all()


@router.post("/seasons", response_model=SeasonOut, status_code=201)
async def create_season(body: SeasonIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    if body.end_date < body.start_date:
        raise AppError("validation_error", 422)
    s = Season(**body.model_dump())
    db.add(s)
    await db.commit()
    return s


@router.put("/seasons/{sid}", response_model=SeasonOut)
async def update_season(sid: int, body: SeasonIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    s = await get_or_404(db, Season, sid)
    for k, val in body.model_dump().items():
        setattr(s, k, val)
    await db.commit()
    return s


# ---------- farmer groups ----------
@router.get("/groups", response_model=list[GroupOut])
async def groups(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(FarmerGroup).order_by(FarmerGroup.name))).scalars().all()


@router.post("/groups", response_model=GroupOut, status_code=201)
async def create_group(body: GroupIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    g = FarmerGroup(**body.model_dump())
    db.add(g)
    await db.flush()
    await audit(db, me.id, "group.create", "farmer_group", g.id, data={"discount_pct": str(g.discount_pct)})
    await db.commit()
    return g


@router.put("/groups/{gid}", response_model=GroupOut)
async def update_group(gid: int, body: GroupIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    g = await get_or_404(db, FarmerGroup, gid)
    if g.discount_pct != body.discount_pct:
        await audit(db, me.id, "group.discount", "farmer_group", gid,
                    data={"from": str(g.discount_pct), "to": str(body.discount_pct)})
    for k, val in body.model_dump().items():
        setattr(g, k, val)
    await db.commit()
    return g


# ---------- services / rates ----------
@router.get("/services", response_model=list[ServiceOut])
async def services(_: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(Service).order_by(Service.id))).scalars().all()


@router.patch("/services/{sid}", response_model=ServiceOut)
async def update_service(sid: int, body: ServiceUpdate, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    s = await get_or_404(db, Service, sid)
    data = body.model_dump(exclude_unset=True)
    money_changes = {k: {"from": str(getattr(s, k)), "to": str(v)} for k, v in data.items()
                     if k in ("rate", "deposit", "late_fee_per_day") and getattr(s, k) != v}
    if money_changes:
        await audit(db, me.id, "service.rate", "service", sid, data=money_changes)
    for k, v in data.items():
        setattr(s, k, v)
    await db.commit()
    return s


# ---------- machines ----------
def machine_out(m: Machine) -> MachineOut:
    out = MachineOut.model_validate(m)
    out.service_state, out.hours_since_service = service_status(
        m.engine_hours, m.last_service_engine_hours, m.service_interval_hours)
    return out


@router.get("/machines", response_model=list[MachineOut])
async def machines(type: str | None = None, status: str | None = None, _: User = Depends(ANY),
                   db: AsyncSession = Depends(get_db)):
    stmt = select(Machine).order_by(Machine.type, Machine.code)
    if type:
        stmt = stmt.where(Machine.type == type)
    if status:
        stmt = stmt.where(Machine.status == status)
    return [machine_out(m) for m in (await db.execute(stmt)).scalars().all()]


@router.post("/machines", response_model=MachineOut, status_code=201)
async def create_machine(body: MachineIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    m = Machine(**body.model_dump())
    db.add(m)
    await db.flush()
    await audit(db, me.id, "machine.create", "machine", m.id)
    await db.commit()
    return machine_out(m)


@router.patch("/machines/{mid}", response_model=MachineOut)
async def update_machine(mid: int, body: MachineUpdate, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    m = await get_or_404(db, Machine, mid)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(m, k, v)
    await db.commit()
    return machine_out(m)


# ---------- tools ----------
@router.get("/tools", response_model=list[ToolOut])
async def tools(status: str | None = None, q: str | None = None, _: User = Depends(STAFF),
                db: AsyncSession = Depends(get_db)):
    stmt = select(Tool).order_by(Tool.type, Tool.code)
    if status:
        stmt = stmt.where(Tool.status == status)
    if q:
        stmt = stmt.where(or_(Tool.code.ilike(f"%{q}%"), Tool.name.ilike(f"%{q}%")))
    return (await db.execute(stmt)).scalars().all()


@router.post("/tools", response_model=ToolOut, status_code=201)
async def create_tool(body: ToolIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    t = Tool(**body.model_dump())
    db.add(t)
    await db.commit()
    return t


@router.patch("/tools/{tid}", response_model=ToolOut)
async def update_tool(tid: int, body: ToolUpdate, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    t = await get_or_404(db, Tool, tid)
    data = body.model_dump(exclude_unset=True)
    if data.get("status") and t.status == "checked_out":
        raise AppError("tool_busy", 409)
    for k, v in data.items():
        setattr(t, k, v)
    await db.commit()
    return t


# ---------- settings ----------
@router.get("/settings")
async def get_settings_(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    return await all_settings(db)


@router.put("/settings")
async def put_settings(body: SettingsIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)) -> dict:
    current = await all_settings(db)
    changed = {}
    for k, v in body.values.items():
        if k not in DEFAULT_SETTINGS:
            raise AppError("validation_error", 422, details={"unknown_key": k})
        if current.get(k) != v:
            changed[k] = {"from": current.get(k), "to": v}
            await set_setting(db, k, v)
    if changed:
        await audit(db, me.id, "settings.update", "settings", None, data=changed)
    await db.commit()
    return await all_settings(db)


# ---------- audit ----------
@router.get("/audit-log", response_model=Page[AuditOut])
async def audit_log(entity_type: str | None = None, action: str | None = None, page: int = 1,
                    page_size: int = Query(50, le=200), _: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    stmt = select(AuditLog).order_by(AuditLog.id.desc())
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"%{action}%"))
    return await paginate(db, stmt, page, page_size)
