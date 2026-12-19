from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin

ROLES = ("owner", "staff", "operator", "mechanic")
LANGS = ("en", "hi")


def in_check(col: str, values: tuple[str, ...], name: str | None = None) -> CheckConstraint:
    vals = ",".join(f"'{v}'" for v in values)
    return CheckConstraint(f"{col} IN ({vals})", name=name or f"{col}_valid")


class User(TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (in_check("role", ROLES), in_check("preferred_language", LANGS))
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(15), unique=True)
    email: Mapped[str | None] = mapped_column(String(200), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), index=True)
    preferred_language: Mapped[str] = mapped_column(String(2), default="en")
    hourly_pay_rate: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    home_village_id: Mapped[int | None] = mapped_column(ForeignKey("villages.id", ondelete="SET NULL"), index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AuditLog(TimestampMixin, Base):
    __tablename__ = "audit_log"
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str] = mapped_column(String(60), index=True)
    entity_id: Mapped[int | None] = mapped_column(BigInteger)
    reason: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict | None] = mapped_column(JSONB)


class Village(TimestampMixin, Base):
    __tablename__ = "villages"
    name_en: Mapped[str] = mapped_column(String(100), unique=True)
    name_hi: Mapped[str] = mapped_column(String(100))
    district: Mapped[str] = mapped_column(String(80), default="Indore")
    bigha_to_acre: Mapped[Decimal] = mapped_column(Numeric(8, 4))
    lat: Mapped[Decimal] = mapped_column(Numeric(9, 6))
    lng: Mapped[Decimal] = mapped_column(Numeric(9, 6))
    __table_args__ = (CheckConstraint("bigha_to_acre > 0", name="bigha_positive"),)


class VillageTravel(TimestampMixin, Base):
    __tablename__ = "village_travel"
    __table_args__ = (UniqueConstraint("from_village_id", "to_village_id", name="uq_village_travel_pair"),
                      CheckConstraint("minutes > 0", name="minutes_positive"))
    from_village_id: Mapped[int] = mapped_column(ForeignKey("villages.id", ondelete="CASCADE"), index=True)
    to_village_id: Mapped[int] = mapped_column(ForeignKey("villages.id", ondelete="CASCADE"), index=True)
    minutes: Mapped[int] = mapped_column(Integer)


class Season(TimestampMixin, Base):
    __tablename__ = "seasons"
    __table_args__ = (in_check("code", ("kharif", "rabi", "zaid")), CheckConstraint("end_date >= start_date", name="dates"))
    code: Mapped[str] = mapped_column(String(20))
    name_en: Mapped[str] = mapped_column(String(80))
    name_hi: Mapped[str] = mapped_column(String(80))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)


class FarmerGroup(TimestampMixin, Base):
    __tablename__ = "farmer_groups"
    __table_args__ = (CheckConstraint("discount_pct >= 0 AND discount_pct <= 50", name="discount_range"),)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    village_id: Mapped[int | None] = mapped_column(ForeignKey("villages.id", ondelete="SET NULL"), index=True)
    leader_name: Mapped[str | None] = mapped_column(String(120))
    leader_phone: Mapped[str | None] = mapped_column(String(15))
    discount_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Service(TimestampMixin, Base):
    __tablename__ = "services"
    __table_args__ = (
        in_check("unit", ("hour", "acre", "day")),
        CheckConstraint("rate >= 0", name="rate_nonneg"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True)
    name_en: Mapped[str] = mapped_column(String(100))
    name_hi: Mapped[str] = mapped_column(String(100))
    unit: Mapped[str] = mapped_column(String(10))
    rate: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    machine_type: Mapped[str | None] = mapped_column(String(20))  # primary machine: tractor / harvester
    implement_type: Mapped[str | None] = mapped_column(String(20))  # seed_drill / straw_reaper
    acres_per_hour: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    deposit: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    late_fee_per_day: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
