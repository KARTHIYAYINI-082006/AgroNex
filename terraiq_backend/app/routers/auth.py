import secrets

from fastapi import APIRouter, Depends, Request
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.firebase_auth import verify_google
from app.models import User
from app.schemas import GoogleIn, LanguageIn, LoginIn, SignupIn, TokenOut, UserOut, clean_phone
from app.security import ANY, client_ip, create_token, hash_password, login_limiter, signup_limiter, verify_password
from app.services.common import audit
from app.services.messaging import notify_users

router = APIRouter(prefix="/auth", tags=["auth"])


def _check_role(user: User, role: str | None) -> None:
    """The sign-in screen sends the role the person picked; it must be the account's own role.
    Checked only after the password, so it never tells a stranger which role a login has."""
    if role and role != user.role:
        raise AppError("wrong_role", 403)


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
    _check_role(user, body.role)
    return TokenOut(access_token=create_token(user), user=UserOut.model_validate(user))


@router.post("/google", response_model=TokenOut)
async def google_login(body: GoogleIn, request: Request, db: AsyncSession = Depends(get_db)):
    """Sign in with a Firebase Google ID token; the verified e-mail must belong to an active user."""
    login_limiter.check(f"login:{client_ip(request)}")
    email, _ = await verify_google(body.id_token)
    user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if not user:
        raise AppError("google_no_account", 404)
    if not user.active:
        raise AppError("account_pending", 403)
    _check_role(user, body.role)
    return TokenOut(access_token=create_token(user), user=UserOut.model_validate(user))


@router.post("/signup", status_code=201)
async def signup(body: SignupIn, request: Request, db: AsyncSession = Depends(get_db)):
    """Create an inactive account and alert the owner, who activates it in Masters → Users."""
    signup_limiter.check(f"signup:{client_ip(request)}")
    email = body.email and str(body.email).lower()
    if body.google_token:  # Google sign-up: the verified Google e-mail is used, no password needed
        email, _ = await verify_google(body.google_token)
    same = or_(User.phone == body.phone, User.email == email) if email else User.phone == body.phone
    if (await db.execute(select(User.id).where(same))).first():
        raise AppError("duplicate", 409)
    u = User(name=body.name.strip(), phone=body.phone, email=email, role=body.role, active=False,
             preferred_language=body.preferred_language, password_hash=hash_password(body.password or secrets.token_urlsafe(24)))
    db.add(u)
    await db.flush()
    await audit(db, None, "user.signup", "user", u.id, data={"role": u.role})
    await notify_users(db, ("owner",), "user_signup", "New account request",
                       f"{u.name} ({u.phone}) asked to join as {u.role}. Open Masters → Users and tick Active to approve.",
                       f"{u.name} ({u.phone}) ने {u.role} के रूप में जुड़ने का अनुरोध किया है। मंज़ूरी के लिए Masters → Users में Active चुनें।",
                       entity_type="user", entity_id=u.id)
    await db.commit()
    return {"ok": True}


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(ANY)):
    return user


@router.patch("/me/language", response_model=UserOut)
async def set_language(body: LanguageIn, user: User = Depends(ANY), db: AsyncSession = Depends(get_db)):
    u = await db.get(User, user.id)
    u.preferred_language = body.preferred_language
    await db.commit()
    return u
