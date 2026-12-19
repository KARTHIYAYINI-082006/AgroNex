from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.schemas import ORM, Crop, Lang, PhoneMixin, Unit, clean_phone

Source = Literal["call", "missed_call", "voice_note", "walk_in", "group", "auto_suggestion"]
Window = Literal["morning", "afternoon", "any"]


# ---------- farmers / fields ----------
class FieldIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    village_id: int | None = None
    size_value: Decimal = Field(gt=0, le=10000)
    size_unit: Unit
    survey_no: str | None = None


class FieldOut(ORM):
    id: int
    farmer_id: int
    village_id: int
    name: str
    area_acres: Decimal
    original_value: Decimal
    original_unit: str
    survey_no: str | None


class FarmerIn(PhoneMixin):
    name: str = Field(min_length=2, max_length=120)
    phone: str | None = None
    email: EmailStr | None = None
    village_id: int
    group_id: int | None = None
    preferred_language: Lang = "hi"
    notes: str | None = None
    field: FieldIn | None = None


class FarmerUpdate(PhoneMixin):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None
    email: EmailStr | None = None
    village_id: int | None = None
    group_id: int | None = None
    preferred_language: Lang | None = None
    notes: str | None = None


class FarmerOut(ORM):
    id: int
    name: str
    phone: str | None
    email: str | None
    village_id: int
    group_id: int | None
    preferred_language: str
    status_token: str
    notes: str | None
    created_at: datetime
    fields: list[FieldOut] = []


# ---------- booking requests ----------
class RequestIn(PhoneMixin):
    phone: str
    source: Source
    farmer_id: int | None = None
    caller_name: str | None = Field(default=None, max_length=120)
    village_id: int | None = None
    preferred_language: Lang = "hi"
    field_id: int | None = None
    new_field: FieldIn | None = None
    service_id: int | None = None
    crop: Crop | None = None
    preferred_date: date | None = None
    time_window: Window = "any"
    notes: str | None = None
    audio_url: str | None = None
    transcript: str | None = None


class RequestUpdate(BaseModel):
    farmer_id: int | None = None
    caller_name: str | None = None
    village_id: int | None = None
    preferred_language: Lang | None = None
    field_id: int | None = None
    new_field: FieldIn | None = None
    service_id: int | None = None
    crop: Crop | None = None
    preferred_date: date | None = None
    time_window: Window | None = None
    notes: str | None = None


class MissedCallIn(PhoneMixin):
    phone: str
    caller_name: str | None = None


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class RequestOut(ORM):
    id: int
    farmer_id: int | None
    phone: str
    caller_name: str | None
    village_id: int | None
    field_id: int | None
    service_id: int | None
    crop: str | None
    preferred_date: date | None
    time_window: str
    source: str
    status: str
    received_at: datetime
    queue_key: datetime
    queue_override_reason: str | None
    group_booking_id: int | None
    audio_url: str | None
    transcript: str | None
    notes: str | None
    close_reason: str | None
    queue_position: int | None = None
    farmer_name: str | None = None
    field_acres: Decimal | None = None


class VoiceOut(BaseModel):
    audio_url: str | None
    transcript: str | None
    language: str | None
    extraction: dict | None
    matched_farmer: FarmerOut | None = None
    matched_village_id: int | None = None
    matched_service_id: int | None = None
    error: dict | None = None


class LookupPhone(BaseModel):
    phone: str

    @field_validator("phone", mode="before")
    @classmethod
    def _p(cls, v):
        return clean_phone(v)
