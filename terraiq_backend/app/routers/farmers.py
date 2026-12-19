from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Farmer, Field, User, Village
from app.schemas import Page
from app.schemas.ops import FarmerIn, FarmerOut, FarmerUpdate, FieldIn, FieldOut
from app.security import STAFF
from app.services.calc import to_acres
from app.services.common import audit, get_or_404, paginate
from app.services.farmers import add_field, farmer_out, farmers_with_fields, find_by_phone, new_status_token

router = APIRouter(tags=["farmers"])


@router.get("/farmers", response_model=Page[FarmerOut])
async def list_farmers(q: str | None = None, village_id: int | None = None, group_id: int | None = None,
                       page: int = 1, page_size: int = Query(25, le=200),
                       _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    stmt = select(Farmer).order_by(Farmer.name)
    if q:
        stmt = stmt.where(or_(Farmer.name.ilike(f"%{q}%"), Farmer.phone.ilike(f"%{q}%")))
    if village_id:
        stmt = stmt.where(Farmer.village_id == village_id)
    if group_id:
        stmt = stmt.where(Farmer.group_id == group_id)
    p = await paginate(db, stmt, page, page_size)
    p["items"] = await farmers_with_fields(db, list(p["items"]))
    return p


@router.get("/farmers/lookup", response_model=FarmerOut | None)
async def lookup(phone: str, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Returning farmer: phone → profile + saved fields (never re-enter a field)."""
    digits = "".join(c for c in phone if c.isdigit())[-10:]
    f = await find_by_phone(db, digits)
    return await farmer_out(db, f.id) if f else None


@router.get("/farmers/{fid}", response_model=FarmerOut)
async def get_farmer(fid: int, _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    return await farmer_out(db, fid)


@router.post("/farmers", response_model=FarmerOut, status_code=201)
async def create_farmer(body: FarmerIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    await get_or_404(db, Village, body.village_id)
    f = Farmer(**body.model_dump(exclude={"field"}), status_token=new_status_token())
    if f.email:
        f.email = f.email.lower()
    db.add(f)
    await db.flush()
    if body.field:
        await add_field(db, f, body.field)
    await db.commit()
    return await farmer_out(db, f.id)


@router.patch("/farmers/{fid}", response_model=FarmerOut)
async def update_farmer(fid: int, body: FarmerUpdate, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    f = await get_or_404(db, Farmer, fid)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(f, k, v)
    await db.commit()
    return await farmer_out(db, fid)


@router.post("/farmers/{fid}/fields", response_model=FieldOut, status_code=201)
async def create_field(fid: int, body: FieldIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    f = await get_or_404(db, Farmer, fid)
    field = await add_field(db, f, body)
    await db.commit()
    return field


@router.put("/fields/{field_id}", response_model=FieldOut)
async def update_field(field_id: int, body: FieldIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    fl = await get_or_404(db, Field, field_id)
    village = await get_or_404(db, Village, body.village_id or fl.village_id)
    new_acres = to_acres(body.size_value, body.size_unit, village.bigha_to_acre)
    if new_acres != fl.area_acres:
        await audit(db, me.id, "field.area_change", "field", fl.id,
                    data={"from_acres": str(fl.area_acres), "to_acres": str(new_acres)})
    fl.name, fl.village_id, fl.area_acres = body.name, village.id, new_acres
    fl.original_value, fl.original_unit, fl.survey_no = body.size_value, body.size_unit, body.survey_no
    await db.commit()
    return fl


@router.get("/convert-area")
async def convert_area(village_id: int, value: float, unit: str, _: User = Depends(STAFF),
                       db: AsyncSession = Depends(get_db)) -> dict:
    v = await get_or_404(db, Village, village_id)
    try:
        return {"acres": to_acres(value, unit, v.bigha_to_acre), "bigha_to_acre": v.bigha_to_acre}
    except ValueError as e:
        raise AppError("validation_error", 422) from e
