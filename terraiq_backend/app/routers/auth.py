from fastapi import APIRouter, Depends, Request
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import User
from app.schemas import LanguageIn, LoginIn, TokenOut, UserOut, clean_phone
from app.security import ANY, client_ip, create_token, login_limiter, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenOut)
async def login(body: LoginIn, request: Request, db: AsyncSession = Depends(get_db)):
    login_limiter.check(f"login:{client_ip(request)}")
    ident = body.login.strip().lower()
    try:
        phone = clean_phone(ident) if "@" not in ident else None
    except ValueError:
        phone = None
    user = (await db.execute(
        select(User).where(or_(User.email == ident, User.phone == (phone or ident)))
    )).scalar_one_or_none()
    if not user or not user.active or not verify_password(body.password, user.password_hash):
        raise AppError("bad_credentials", 401)
    return TokenOut(access_token=create_token(user), user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(ANY)):
    return user


@router.patch("/me/language", response_model=UserOut)
async def set_language(body: LanguageIn, user: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, user.id)
    u.preferred_language = body.preferred_language
    await db.commit()
    return u
