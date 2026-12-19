"""Integration fixtures: every test runs inside one outer DB transaction that is rolled back,
so tests never leave data behind in Neon (routes' commits become savepoint releases)."""
import os
import secrets

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

os.environ.setdefault("SMS_MODE", "demo")

from app.config import get_settings  # noqa: E402
from app.db import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.security import create_token, hash_password  # noqa: E402


@pytest.fixture
async def conn():
    engine = create_async_engine(get_settings().async_database_url, poolclass=NullPool,
                                 connect_args={"statement_cache_size": 0})
    async with engine.connect() as c:
        trans = await c.begin()
        yield c
        await trans.rollback()
    await engine.dispose()


@pytest.fixture
async def db(conn):
    session = AsyncSession(bind=conn, join_transaction_mode="create_savepoint", expire_on_commit=False)
    yield session
    await session.close()


@pytest.fixture
async def client(db):
    async def _get_db():
        yield db

    app.dependency_overrides[get_db] = _get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()


async def make_user(db: AsyncSession, role: str, lang: str = "en") -> tuple[User, dict]:
    phone = "9" + "".join(secrets.choice("0123456789") for _ in range(9))
    u = User(name=f"Test {role}", phone=phone, role=role, preferred_language=lang,
             password_hash=hash_password("test-pass-123"), hourly_pay_rate=150)
    db.add(u)
    await db.flush()
    return u, {"Authorization": f"Bearer {create_token(u)}"}


@pytest.fixture
async def owner(db):
    return await make_user(db, "owner")


@pytest.fixture
async def staff(db):
    return await make_user(db, "staff")


@pytest.fixture(autouse=True)
def _no_background_dispatch(monkeypatch):
    """Messages are stored (SMS_MODE=demo); skip the post-response sender that uses the global pool."""
    from app.services import messaging

    async def _noop(*_a, **_k):
        return 0

    monkeypatch.setattr(messaging, "dispatch_queued", _noop)
