from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin
from app.models.core import in_check

MACHINE_TYPES = ("tractor", "seed_drill", "harvester", "straw_reaper")
MACHINE_STATUS = ("available", "breakdown", "maintenance", "retired")
TOOL_TYPES = ("battery_sprayer", "water_pump")


class Machine(TimestampMixin, Base):
    __tablename__ = "machines"
    __table_args__ = (
        in_check("type", MACHINE_TYPES),
        in_check("status", MACHINE_STATUS),
        CheckConstraint("engine_hours >= 0", name="engine_hours_nonneg"),
        CheckConstraint("service_interval_hours > 0", name="interval_positive"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    type: Mapped[str] = mapped_column(String(20), index=True)
    model: Mapped[str | None] = mapped_column(String(120))
    registration_no: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20), default="available", index=True)
    engine_hours: Mapped[Decimal] = mapped_column(Numeric(10, 1), default=0)
    service_interval_hours: Mapped[Decimal] = mapped_column(Numeric(8, 1), default=250)
    last_service_engine_hours: Mapped[Decimal] = mapped_column(Numeric(10, 1), default=0)
    last_service_date: Mapped[date | None] = mapped_column(Date)
    purchase_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    purchase_date: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)


class OperatorUnavailability(TimestampMixin, Base):
    __tablename__ = "operator_unavailability"
    __table_args__ = (CheckConstraint("to_ts > from_ts", name="range_valid"),)
    operator_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    from_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    to_ts: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    reason: Mapped[str] = mapped_column(String(200))


class Tool(TimestampMixin, Base):
    __tablename__ = "tools"
    __table_args__ = (in_check("type", TOOL_TYPES), in_check("status", ("available", "checked_out", "damaged", "retired")))
    code: Mapped[str] = mapped_column(String(30), unique=True)
    type: Mapped[str] = mapped_column(String(20), index=True)
    name: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(20), default="available", index=True)
    condition_note: Mapped[str | None] = mapped_column(Text)


class ToolCheckout(TimestampMixin, Base):
    __tablename__ = "tool_checkouts"
    __table_args__ = (
        Index("uq_tool_open_checkout", "tool_id", unique=True, postgresql_where=text("returned_at IS NULL")),
        CheckConstraint("planned_days >= 1", name="planned_days_min"),
        CheckConstraint("damage_charge >= 0", name="damage_nonneg"),
    )
    tool_id: Mapped[int] = mapped_column(ForeignKey("tools.id", ondelete="RESTRICT"), index=True)
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="RESTRICT"), index=True)
    service_id: Mapped[int] = mapped_column(ForeignKey("services.id", ondelete="RESTRICT"))
    checked_out_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    planned_days: Mapped[int] = mapped_column(Integer)
    due_date: Mapped[date] = mapped_column(Date, index=True)
    rate_per_day: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    late_fee_per_day: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    deposit: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    out_condition: Mapped[str] = mapped_column(Text)
    out_photo_url: Mapped[str | None] = mapped_column(String(500))
    out_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    in_condition: Mapped[str | None] = mapped_column(Text)
    in_photo_url: Mapped[str | None] = mapped_column(String(500))
    in_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    damage_charge: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    late_days: Mapped[int] = mapped_column(Integer, default=0)
    rent_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    late_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    deposit_deducted: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    deposit_refund: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    excess_damage: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    last_reminder_on: Mapped[date | None] = mapped_column(Date)
    invoice_id: Mapped[int | None] = mapped_column(ForeignKey("invoices.id", ondelete="SET NULL"), index=True)


class SparePart(TimestampMixin, Base):
    __tablename__ = "spare_parts"
    __table_args__ = (CheckConstraint("qty >= 0", name="qty_nonneg"), CheckConstraint("min_qty >= 0", name="min_nonneg"))
    name: Mapped[str] = mapped_column(String(120))
    part_no: Mapped[str] = mapped_column(String(60), unique=True)
    machine_type: Mapped[str] = mapped_column(String(20), index=True)
    qty: Mapped[int] = mapped_column(Integer, default=0)
    min_qty: Mapped[int] = mapped_column(Integer, default=1)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)


class Breakdown(TimestampMixin, Base):
    __tablename__ = "breakdowns"
    __table_args__ = (in_check("status", ("reported", "acknowledged", "fixing", "fixed")),)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id", ondelete="CASCADE"), index=True)
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("bookings.id", ondelete="SET NULL"), index=True)
    reported_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    mechanic_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    description: Mapped[str] = mapped_column(Text)
    photo_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(20), default="reported", index=True)
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fixed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MaintenanceRecord(TimestampMixin, Base):
    __tablename__ = "maintenance_records"
    __table_args__ = (in_check("kind", ("service", "repair")),)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id", ondelete="CASCADE"), index=True)
    breakdown_id: Mapped[int | None] = mapped_column(ForeignKey("breakdowns.id", ondelete="SET NULL"), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    description: Mapped[str] = mapped_column(Text)
    engine_hours_at: Mapped[Decimal] = mapped_column(Numeric(10, 1))
    labour_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    parts_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    total_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    performed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class MaintenancePart(TimestampMixin, Base):
    __tablename__ = "maintenance_parts"
    __table_args__ = (CheckConstraint("qty > 0", name="qty_positive"),)
    record_id: Mapped[int] = mapped_column(ForeignKey("maintenance_records.id", ondelete="CASCADE"), index=True)
    part_id: Mapped[int] = mapped_column(ForeignKey("spare_parts.id", ondelete="RESTRICT"), index=True)
    qty: Mapped[int] = mapped_column(Integer)
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 2))


class DieselLog(TimestampMixin, Base):
    __tablename__ = "diesel_logs"
    __table_args__ = (CheckConstraint("litres > 0", name="litres_positive"), CheckConstraint("amount >= 0", name="amount_nonneg"))
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id", ondelete="CASCADE"), index=True)
    booking_id: Mapped[int | None] = mapped_column(ForeignKey("bookings.id", ondelete="SET NULL"), index=True)
    litres: Mapped[Decimal] = mapped_column(Numeric(8, 2))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    meter_reading: Mapped[Decimal] = mapped_column(Numeric(10, 1))
    photo_url: Mapped[str | None] = mapped_column(String(500))
    entered_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    filled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
