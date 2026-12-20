import time
from collections import defaultdict, deque
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_db
from app.errors import AppError
from app.models import User

_ph = PasswordHasher()
_bearer = HTTPBearer(auto_error=False)


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return _ph.verify(hashed, pw)
    except VerificationError:
        return False
    except Exception:
        return False


def create_token(user: User) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    claims = {"sub": str(user.id), "role": user.role, "iat": now, "exp": now + timedelta(hours=s.JWT_EXPIRE_HOURS)}
    return jwt.encode(claims, s.JWT_SECRET, algorithm="HS256")


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer), db: AsyncSession = Depends(get_db)
) -> User:
    if not creds:
        raise AppError("unauthorized", 401)
    try:
        claims = jwt.decode(creds.credentials, get_settings().JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise AppError("unauthorized", 401) from e
    user = await db.get(User, int(claims["sub"]))
    if not user or not user.active:
        raise AppError("unauthorized", 401)
    return user


def require_roles(*roles: str):
    async def dep(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise AppError("forbidden", 403)
        return user

    return dep


OWNER = require_roles("owner")
STAFF = require_roles("owner", "staff")
OPERATOR = require_roles("owner", "staff", "operator")
MECHANIC = require_roles("owner", "staff", "mechanic")
ANY = require_roles("owner", "staff", "operator", "mechanic")


class RateLimiter:
    """Small in-process sliding-window limiter (per instance)."""

    def __init__(self, limit: int, window_s: int):
        self.limit, self.window = limit, window_s
        self.hits: dict[str, deque] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            raise AppError("rate_limited", 429)
        q.append(now)


login_limiter = RateLimiter(10, 60)
otp_limiter = RateLimiter(10, 60)
signup_limiter = RateLimiter(5, 3600)


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "?")
