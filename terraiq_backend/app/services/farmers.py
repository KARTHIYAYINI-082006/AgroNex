import secrets

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.models import BookingRequest, Farmer, Field, Village
from app.schemas.ops import FarmerOut, FieldIn, FieldOut
from app.services.calc import to_acres


def new_status_token() -> str:
    return secrets.token_urlsafe(24)


async def add_field(db: AsyncSession, farmer: Farmer, f: FieldIn) -> Field:
    village = await db.get(Village, f.village_id or farmer.village_id)
    if village is None:
        raise AppError("not_found", 404)
    acres = to_acres(f.size_value, f.size_unit, village.bigha_to_acre)
    field = Field(farmer_id=farmer.id, village_id=village.id, name=f.name, area_acres=acres,
                  original_value=f.size_value, original_unit=f.size_unit, survey_no=f.survey_no)
    db.add(field)
    await db.flush()
    return field


async def farmer_out(db: AsyncSession, farmer_id: int) -> FarmerOut:
    f = await db.get(Farmer, farmer_id)
    if f is None:
        raise AppError("not_found", 404)
    fields = (await db.execute(select(Field).where(Field.farmer_id == farmer_id).order_by(Field.id))).scalars().all()
    out = FarmerOut.model_validate(f)
    out.fields = [FieldOut.model_validate(x) for x in fields]
    return out


def _field_out(f: Field) -> FieldOut:
    return FieldOut.model_validate(f)


async def farmers_with_fields(db: AsyncSession, farmers: list[Farmer]) -> list[FarmerOut]:
    ids = [f.id for f in farmers]
    fields = (await db.execute(select(Field).where(Field.farmer_id.in_(ids)).order_by(Field.id))).scalars().all() if ids else []
    by: dict[int, list] = {}
    for fl in fields:
        by.setdefault(fl.farmer_id, []).append(_field_out(fl))
    outs = []
    for f in farmers:
        o = FarmerOut.model_validate(f)
        o.fields = by.get(f.id, [])
        outs.append(o)
    return outs


async def find_by_phone(db: AsyncSession, phone: str) -> Farmer | None:
    return (await db.execute(select(Farmer).where(Farmer.phone == phone))).scalar_one_or_none()


async def queue_positions(db: AsyncSession) -> dict[int, int]:
    """Fair FIFO position per service among open ('new') requests, ordered by queue_key then id."""
    rn = func.row_number().over(partition_by=BookingRequest.service_id,
                                order_by=(BookingRequest.queue_key, BookingRequest.id))
    rows = (await db.execute(select(BookingRequest.id, rn).where(BookingRequest.status == "new"))).all()
    return {r[0]: r[1] for r in rows}

