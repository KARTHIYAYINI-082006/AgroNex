"""Verify Firebase (Google sign-in) ID tokens locally against Google's published signing keys."""
import asyncio

import jwt

from app.config import get_settings
from app.errors import AppError

_JWKS = jwt.PyJWKClient(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
    cache_keys=True, lifespan=3600, timeout=10,
)


def _verify(token: str, project_id: str) -> dict:
    key = _JWKS.get_signing_key_from_jwt(token).key
    return jwt.decode(
        token, key, algorithms=["RS256"], audience=project_id, issuer=f"https://securetoken.google.com/{project_id}",
        options={"require": ["exp", "iat", "sub", "aud", "iss"]}, leeway=30,
    )


async def verify_google(token: str) -> tuple[str, str]:
    """Return (verified e-mail in lower case, display name) or raise AppError."""
    project_id = get_settings().FIREBASE_PROJECT_ID
    if not project_id:
        raise AppError("google_disabled", 503)
    try:
        claims = await asyncio.to_thread(_verify, token, project_id)
    except (jwt.PyJWTError, OSError) as exc:
        raise AppError("google_invalid", 401) from exc
    email = (claims.get("email") or "").strip().lower()
    if not email or not claims.get("email_verified"):
        raise AppError("google_invalid", 401)
    return email, (claims.get("name") or "").strip()
