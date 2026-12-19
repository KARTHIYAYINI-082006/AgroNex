from decimal import Decimal

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin
from app.models.core import LANGS, in_check


class Farmer(TimestampMixin, Base):
    __tablename__ = "farmers"
    __table_args__ = (in_check("preferred_language", LANGS),)
    name: Mapped[str] = mapped_column(String(120), index=True)
    phone: Mapped[str | None] = mapped_column(String(15), unique=True)
    email: Mapped[str | None] = mapped_column(String(200))
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id", ondelete="RESTRICT"), index=True)
    group_id: Mapped[int | None] = mapped_column(ForeignKey("farmer_groups.id", ondelete="SET NULL"), index=True)
    preferred_language: Mapped[str] = mapped_column(String(2), default="hi")
    status_token: Mapped[str] = mapped_column(String(64), unique=True)
    notes: Mapped[str | None] = mapped_column(Text)


class Field(TimestampMixin, Base):
    __tablename__ = "fields"
    __table_args__ = (
        CheckConstraint("area_acres > 0", name="area_positive"),
        in_check("original_unit", ("acre", "bigha")),
    )
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="CASCADE"), index=True)
    village_id: Mapped[int] = mapped_column(ForeignKey("villages.id", ondelete="RESTRICT"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    area_acres: Mapped[Decimal] = mapped_column(Numeric(10, 3))
    original_value: Mapped[Decimal] = mapped_column(Numeric(10, 3))
    original_unit: Mapped[str] = mapped_column(String(10))
    survey_no: Mapped[str | None] = mapped_column(String(40))
