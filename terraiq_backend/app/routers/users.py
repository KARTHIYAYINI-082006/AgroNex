import secrets

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import OperatorUnavailability, User
from app.schemas import Page, UnavailabilityIn, UnavailabilityOut, UserIn, UserOut, UserUpdate
from app.security import OWNER, STAFF, hash_password
from app.services.common import audit, get_or_404, paginate

router = APIRouter(tags=["users"])


@router.get("/users", response_model=Page[UserOut])
async def list_users(role: str | None = None, q: str | None = None, active: bool | None = None,
                     page: int = 1, page_size: int = Query(50, le=200),
                     _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    stmt = select(User).order_by(User.role, User.name)
    if role:
        stmt = stmt.where(User.role == role)
    if active is not None:
        stmt = stmt.where(User.active.is_(active))
    if q:
        stmt = stmt.where(or_(User.name.ilike(f"%{q}%"), User.phone.ilike(f"%{q}%")))
    return await paginate(db, stmt, page, page_size)


@router.post("/users", response_model=UserOut, status_code=201)
async def create_user(body: UserIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    lang = body.preferred_language or ("hi" if body.role in ("operator", "mechanic") else "en")
    u = User(name=body.name, phone=body.phone, email=(body.email or None) and str(body.email).lower(),
             role=body.role, preferred_language=lang, hourly_pay_rate=body.hourly_pay_rate,
             home_village_id=body.home_village_id, active=body.active,
             password_hash=hash_password(body.password or secrets.token_urlsafe(12)))
    db.add(u)
    await db.flush()
    await audit(db, me.id, "user.create", "user", u.id, data={"role": u.role})
    await db.commit()
    return u


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(user_id: int, body: UserUpdate, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    u = await get_or_404(db, User, user_id)
    data = body.model_dump(exclude_unset=True)
    if "password" in data:
        pw = data.pop("password")
        if pw:
            u.password_hash = hash_password(pw)
    if "email" in data and data["email"]:
        data["email"] = str(data["email"]).lower()
    if u.id == me.id and data.get("active") is False:
        raise AppError("invalid_state", 400)
    if "hourly_pay_rate" in data:
        await audit(db, me.id, "user.pay_rate", "user", u.id,
                    data={"from": str(u.hourly_pay_rate), "to": str(data["hourly_pay_rate"])})
    for k, v in data.items():
        setattr(u, k, v)
    await db.commit()
    return u


@router.get("/operator-unavailability", response_model=list[UnavailabilityOut])
async def list_unavailability(operator_id: int | None = None, _: User = Depends(STAFF),
                              db: AsyncSession = Depends(get_db)):
    stmt = select(OperatorUnavailability).order_by(OperatorUnavailability.from_ts.desc()).limit(300)
    if operator_id:
        stmt = stmt.where(OperatorUnavailability.operator_id == operator_id)
    return (await db.execute(stmt)).scalars().all()


@router.post("/operator-unavailability", response_model=UnavailabilityOut, status_code=201)
async def add_unavailability(body: UnavailabilityIn, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    if body.to_ts <= body.from_ts:
        raise AppError("validation_error", 422)
    op = await get_or_404(db, User, body.operator_id)
    if op.role != "operator":
        raise AppError("validation_error", 422)
    row = OperatorUnavailability(**body.model_dump())
    db.add(row)
    await db.commit()
    return row


@router.delete("/operator-unavailability/{row_id}")
async def delete_unavailability(row_id: int, me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    row = await get_or_404(db, OperatorUnavailability, row_id)
    await audit(db, me.id, "unavailability.delete", "operator_unavailability", row_id,
                data={"operator_id": row.operator_id})
    await db.delete(row)
    await db.commit()
    return {"ok": True}
