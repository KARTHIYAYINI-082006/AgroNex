from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field

from app.schemas import ORM


class BookingIn(BaseModel):
    request_id: int
    start: datetime
    machine_id: int
    implement_id: int | None = None
    operator_id: int
    override_reason: str | None = Field(default=None, max_length=500)


class RescheduleIn(BaseModel):
    start: datetime
    machine_id: int | None = None
    implement_id: int | None = None
    operator_id: int | None = None
    reason: str = Field(min_length=3, max_length=500)


class ShiftIn(BaseModel):
    date: date
    days: int = Field(ge=-30, le=30)
    reason: str = Field(min_length=3, max_length=500)
    service_id: int | None = None


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)
    requeue: bool = True


class DelayIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class QueueMoveIn(BaseModel):
    before_request_id: int
    reason: str = Field(min_length=3, max_length=500)


class SuggestOut(BaseModel):
    start: datetime
    end: datetime
    blocked_from: datetime
    travel_minutes: int
    machine_id: int
    implement_id: int | None
    operator_id: int


class BookingOut(ORM):
    id: int
    request_id: int | None
    farmer_id: int
    field_id: int
    service_id: int
    machine_id: int
    implement_id: int | None
    operator_id: int
    crop: str | None
    scheduled_start: datetime
    scheduled_end: datetime
    blocked_from: datetime
    blocked_to: datetime
    travel_minutes: int
    travel_from_village_id: int | None
    est_acres: Decimal
    rate: Decimal
    discount_pct: Decimal
    status: str
    delay_reason: str | None
    override_reason: str | None
    farmer_name: str = ""
    farmer_phone: str | None = None
    village_id: int = 0
    field_name: str = ""
    job_status: str | None = None


class GroupMemberIn(BaseModel):
    farmer_id: int
    field_id: int


class GroupBookingIn(BaseModel):
    group_id: int
    service_id: int
    preferred_date: date | None = None
    crop: str | None = None
    notes: str | None = None
    members: list[GroupMemberIn] = Field(min_length=1, max_length=100)


class GroupMemberOut(BaseModel):
    farmer_id: int
    farmer_name: str
    field_id: int
    field_name: str
    acres: Decimal
    request_id: int | None
    request_status: str | None
    booking_id: int | None
    booking_start: datetime | None


class GroupBookingOut(BaseModel):
    id: int
    group_id: int
    group_name: str
    service_id: int
    preferred_date: date | None
    discount_pct: Decimal
    notes: str | None
    created_at: datetime
    members: list[GroupMemberOut]


class ShiftResult(BaseModel):
    moved: list[int]
    failed: list[dict]
