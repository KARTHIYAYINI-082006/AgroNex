from collections.abc import AsyncIterator
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Identity, MetaData, func
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.config import get_settings

NAMING = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


class TimestampMixin:
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=False), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


settings = get_settings()
if settings.DNS_FALLBACK:
    from app import dns_fallback

    dns_fallback.install()


def make_engine(**kw) -> AsyncEngine:
    """The one place engines are built (app, Alembic, tests), so DB_WS_TUNNEL applies everywhere."""
    if settings.DB_WS_TUNNEL:
        from app import db_tunnel

        kw["async_creator"] = db_tunnel.creator(settings.DATABASE_URL)
    else:
        kw["connect_args"] = {"statement_cache_size": 0}
    return create_async_engine(settings.async_database_url, **kw)


engine = make_engine(pool_pre_ping=True, pool_size=5, max_overflow=5, pool_recycle=300)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
