from datetime import date, datetime
from decimal import Decimal
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

T = TypeVar("T")

Lang = Literal["en", "hi"]
Role = Literal["owner", "staff", "operator", "mechanic"]
MachineType = Literal["tractor", "seed_drill", "harvester", "straw_reaper"]
Crop = Literal["soybean", "wheat", "other"]
Unit = Literal["acre", "bigha"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class Msg(BaseModel):
    ok: bool = True
    detail: str | None = None


def clean_phone(v: str | None) -> str | None:
    if v is None or v == "":
        return None
    digits = "".join(c for c in v if c.isdigit())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) != 10 or digits[0] not in "6789":
        raise ValueError("phone must be a 10-digit Indian mobile number")
    return digits


class PhoneMixin(BaseModel):
    @field_validator("phone", mode="before", check_fields=False)
    @classmethod
    def _phone(cls, v):
        return clean_phone(v)


# ---------- auth / users ----------
class LoginIn(BaseModel):
    login: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=200)
    role: Role | None = None  # the role picked on the sign-in screen; must be the account's own role


class SignupIn(PhoneMixin):
    """Self sign-up: always creates an inactive account that the owner must switch on."""
    name: str = Field(min_length=2, max_length=120)
    phone: str
    email: EmailStr | None = None
    role: Literal["staff", "operator", "mechanic"]
    preferred_language: Lang = "en"
    password: str | None = Field(default=None, min_length=8, max_length=200)
    google_token: str | None = Field(default=None, max_length=4096)

    @model_validator(mode="after")
    def _password_or_google(self):
        if not (self.password or self.google_token):
            raise ValueError("password or google_token is required")
        return self


class GoogleIn(BaseModel):
    id_token: str = Field(min_length=20, max_length=4096)
    role: Role | None = None


class UserOut(ORM):
    id: int
    name: str
    phone: str
    email: str | None
    role: str
    preferred_language: str
    hourly_pay_rate: Decimal
    home_village_id: int | None
    active: bool


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class LanguageIn(BaseModel):
    preferred_language: Lang


class UserIn(PhoneMixin):
    name: str = Field(min_length=2, max_length=120)
    phone: str
    email: EmailStr | None = None
    role: Literal["staff", "operator", "mechanic", "owner"]
    preferred_language: Lang | None = None
    hourly_pay_rate: Decimal = Decimal(0)
    home_village_id: int | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)
    active: bool = True


class UserUpdate(PhoneMixin):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None
    email: EmailStr | None = None
    preferred_language: Lang | None = None
    hourly_pay_rate: Decimal | None = None
    home_village_id: int | None = None
    password: str | None = Field(default=None, min_length=8, max_length=200)
    active: bool | None = None


# ---------- masters ----------
class VillageIn(BaseModel):
    name_en: str = Field(min_length=2, max_length=100)
    name_hi: str = Field(min_length=1, max_length=100)
    district: str = "Indore"
    bigha_to_acre: Decimal = Field(gt=0, lt=5)
    lat: Decimal = Field(ge=-90, le=90)
    lng: Decimal = Field(ge=-180, le=180)


class VillageOut(ORM, VillageIn):
    id: int


class TravelIn(BaseModel):
    from_village_id: int
    to_village_id: int
    minutes: int = Field(gt=0, le=600)


class TravelOut(ORM, TravelIn):
    id: int


class SeasonIn(BaseModel):
    code: Literal["kharif", "rabi", "zaid"]
    name_en: str
    name_hi: str
    start_date: date
    end_date: date


class SeasonOut(ORM, SeasonIn):
    id: int


class GroupIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    village_id: int | None = None
    leader_name: str | None = None
    leader_phone: str | None = None
    discount_pct: Decimal = Field(default=Decimal(0), ge=0, le=50)
    active: bool = True

    @field_validator("leader_phone", mode="before")
    @classmethod
    def _p(cls, v):
        return clean_phone(v)


class GroupOut(ORM, GroupIn):
    id: int


class ServiceOut(ORM):
    id: int
    code: str
    name_en: str
    name_hi: str
    unit: str
    rate: Decimal
    machine_type: str | None
    implement_type: str | None
    acres_per_hour: Decimal | None
    deposit: Decimal
    late_fee_per_day: Decimal
    active: bool


class ServiceUpdate(BaseModel):
    name_en: str | None = None
    name_hi: str | None = None
    rate: Decimal | None = Field(default=None, ge=0)
    acres_per_hour: Decimal | None = Field(default=None, gt=0)
    deposit: Decimal | None = Field(default=None, ge=0)
    late_fee_per_day: Decimal | None = Field(default=None, ge=0)
    active: bool | None = None


class MachineIn(BaseModel):
    code: str = Field(min_length=1, max_length=30)
    name: str = Field(min_length=1, max_length=120)
    type: MachineType
    model: str | None = None
    registration_no: str | None = None
    engine_hours: Decimal = Field(default=Decimal(0), ge=0)
    service_interval_hours: Decimal = Field(default=Decimal(250), gt=0)
    last_service_engine_hours: Decimal = Field(default=Decimal(0), ge=0)
    last_service_date: date | None = None
    purchase_cost: Decimal | None = Field(default=None, ge=0)
    purchase_date: date | None = None
    notes: str | None = None


class MachineUpdate(BaseModel):
    name: str | None = None
    model: str | None = None
    registration_no: str | None = None
    status: Literal["available", "breakdown", "maintenance", "retired"] | None = None
    service_interval_hours: Decimal | None = Field(default=None, gt=0)
    purchase_cost: Decimal | None = Field(default=None, ge=0)
    purchase_date: date | None = None
    notes: str | None = None


class MachineOut(ORM):
    id: int
    code: str
    name: str
    type: str
    model: str | None
    registration_no: str | None
    status: str
    engine_hours: Decimal
    service_interval_hours: Decimal
    last_service_engine_hours: Decimal
    last_service_date: date | None
    purchase_cost: Decimal | None
    purchase_date: date | None
    notes: str | None
    service_state: str | None = None
    hours_since_service: Decimal | None = None


class ToolIn(BaseModel):
    code: str = Field(min_length=1, max_length=30)
    type: Literal["battery_sprayer", "water_pump"]
    name: str
    condition_note: str | None = None


class ToolUpdate(BaseModel):
    name: str | None = None
    status: Literal["available", "damaged", "retired"] | None = None
    condition_note: str | None = None


class ToolOut(ORM):
    id: int
    code: str
    type: str
    name: str
    status: str
    condition_note: str | None


class UnavailabilityIn(BaseModel):
    operator_id: int
    from_ts: datetime
    to_ts: datetime
    reason: str = Field(min_length=2, max_length=200)


class UnavailabilityOut(ORM, UnavailabilityIn):
    id: int


class SettingsIn(BaseModel):
    values: dict[str, Any]


class AuditOut(ORM):
    id: int
    actor_id: int | None
    action: str
    entity_type: str
    entity_id: int | None
    reason: str | None
    data: dict | None
    created_at: datetime
