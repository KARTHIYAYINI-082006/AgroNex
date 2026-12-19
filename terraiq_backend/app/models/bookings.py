from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin
from app.models.core import in_check

REQUEST_SOURCES = ("call", "missed_call", "voice_note", "walk_in", "group", "auto_suggestion")
REQUEST_STATUS = ("callback_pending", "new", "scheduled", "closed")
CROPS = ("soybean", "wheat", "other")
WINDOWS = ("morning", "afternoon", "any")
BOOKING_STATUS = ("scheduled", "in_progress", "completed", "delayed", "cancelled")
ACTIVE_BOOKING = text("status <> 'cancelled'")


class GroupBooking(TimestampMixin, Base):
    __tablename__ = "group_bookings"
    group_id: Mapped[int] = mapped_column(ForeignKey("farmer_groups.id", ondelete="RESTRICT"), index=True)
    service_id: Mapped[int] = mapped_column(ForeignKey("services.id", ondelete="RESTRICT"))
    preferred_date: Mapped[date | None] = mapped_column(Date)
    discount_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0)
    notes: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class GroupBookingMember(TimestampMixin, Base):
    __tablename__ = "group_booking_members"
    group_booking_id: Mapped[int] = mapped_column(ForeignKey("group_bookings.id", ondelete="CASCADE"), index=True)
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="RESTRICT"), index=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="RESTRICT"))
    request_id: Mapped[int | None] = mapped_column(ForeignKey("booking_requests.id", ondelete="SET NULL"), index=True)


class BookingRequest(TimestampMixin, Base):
    __tablename__ = "booking_requests"
    __table_args__ = (
        in_check("source", REQUEST_SOURCES),
        in_check("status", REQUEST_STATUS),
        CheckConstraint("crop IS NULL OR crop IN ('soybean','wheat','other')", name="crop_valid"),
        in_check("time_window", WINDOWS),
    )
    farmer_id: Mapped[int | None] = mapped_column(ForeignKey("farmers.id", ondelete="SET NULL"), index=True)
    phone: Mapped[str] = mapped_column(String(15), index=True)
    caller_name: Mapped[str | None] = mapped_column(String(120))
    village_id: Mapped[int | None] = mapped_column(ForeignKey("villages.id", ondelete="SET NULL"), index=True)
    field_id: Mapped[int | None] = mapped_column(ForeignKey("fields.id", ondelete="SET NULL"), index=True)
    service_id: Mapped[int | None] = mapped_column(ForeignKey("services.id", ondelete="SET NULL"), index=True)
    crop: Mapped[str | None] = mapped_column(String(20))
    preferred_date: Mapped[date | None] = mapped_column(Date, index=True)
    time_window: Mapped[str] = mapped_column(String(10), default="any")
    source: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="new", index=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    queue_key: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)
    queue_override_reason: Mapped[str | None] = mapped_column(Text)
    queue_override_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    group_booking_id: Mapped[int | None] = mapped_column(ForeignKey("group_bookings.id", ondelete="SET NULL"), index=True)
    audio_url: Mapped[str | None] = mapped_column(String(500))
    transcript: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    close_reason: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Booking(TimestampMixin, Base):
    __tablename__ = "bookings"
    __table_args__ = (
        in_check("status", BOOKING_STATUS),
        CheckConstraint("blocked_to > blocked_from", name="block_range"),
        CheckConstraint("scheduled_end > scheduled_start", name="sched_range"),
        ExcludeConstraint(("machine_id", "="), (func.tstzrange(text("blocked_from"), text("blocked_to")), "&&"),
                          name="ex_bookings_machine_overlap", using="gist", where=ACTIVE_BOOKING),
        ExcludeConstraint(("implement_id", "="), (func.tstzrange(text("blocked_from"), text("blocked_to")), "&&"),
                          name="ex_bookings_implement_overlap", using="gist", where=ACTIVE_BOOKING),
        ExcludeConstraint(("operator_id", "="), (func.tstzrange(text("blocked_from"), text("blocked_to")), "&&"),
                          name="ex_bookings_operator_overlap", using="gist", where=ACTIVE_BOOKING),
    )
    request_id: Mapped[int | None] = mapped_column(ForeignKey("booking_requests.id", ondelete="SET NULL"), index=True)
    farmer_id: Mapped[int] = mapped_column(ForeignKey("farmers.id", ondelete="RESTRICT"), index=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="RESTRICT"), index=True)
    service_id: Mapped[int] = mapped_column(ForeignKey("services.id", ondelete="RESTRICT"), index=True)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id", ondelete="RESTRICT"), index=True)
    implement_id: Mapped[int | None] = mapped_column(ForeignKey("machines.id", ondelete="RESTRICT"), index=True)
    operator_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    crop: Mapped[str | None] = mapped_column(String(20))
    scheduled_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    scheduled_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    blocked_from: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    blocked_to: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    travel_minutes: Mapped[int] = mapped_column(Integer, default=0)
    travel_from_village_id: Mapped[int | None] = mapped_column(ForeignKey("villages.id", ondelete="SET NULL"))
    est_acres: Mapped[Decimal] = mapped_column(Numeric(10, 3))
    rate: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    discount_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=0)
    status: Mapped[str] = mapped_column(String(20), default="scheduled", index=True)
    delay_reason: Mapped[str | None] = mapped_column(Text)
    override_reason: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class JobLog(TimestampMixin, Base):
    __tablename__ = "job_logs"
    __table_args__ = (
        in_check("status", ("started", "ended", "confirmed")),
        CheckConstraint("meter_end IS NULL OR meter_end >= meter_start", name="meter_order"),
        CheckConstraint("stuck_minutes >= 0", name="stuck_nonneg"),
        CheckConstraint("confirmed_via IS NULL OR confirmed_via IN ('farmer_otp','staff')", name="confirmed_via_valid"),
    )
    booking_id: Mapped[int] = mapped_column(ForeignKey("bookings.id", ondelete="CASCADE"), unique=True)
    operator_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    machine_id: Mapped[int] = mapped_column(ForeignKey("machines.id", ondelete="RESTRICT"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="started", index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    meter_start: Mapped[Decimal] = mapped_column(Numeric(10, 1))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    meter_end: Mapped[Decimal | None] = mapped_column(Numeric(10, 1))
    acres_covered: Mapped[Decimal | None] = mapped_column(Numeric(10, 3))
    stuck_minutes: Mapped[int] = mapped_column(Integer, default=0)
    stuck_reason: Mapped[str | None] = mapped_column(String(200))
    photo_url: Mapped[str | None] = mapped_column(String(500))
    notes: Mapped[str | None] = mapped_column(Text)
    acre_mismatch: Mapped[bool] = mapped_column(Boolean, default=False)
    billable_qty: Mapped[Decimal | None] = mapped_column(Numeric(10, 3))
    amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    otp_hash: Mapped[str | None] = mapped_column(String(128))
    otp_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    otp_attempts: Mapped[int] = mapped_column(Integer, default=0)
    otp_sent_count: Mapped[int] = mapped_column(Integer, default=0)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    confirmed_via: Mapped[str | None] = mapped_column(String(20))
    staff_confirm_reason: Mapped[str | None] = mapped_column(Text)
    confirmed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    invoice_id: Mapped[int | None] = mapped_column(ForeignKey("invoices.id", ondelete="SET NULL"), index=True)
