"""Pure business-rule calculations (no DB) — unit tested."""
import hashlib
import hmac
import math
import secrets
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

IST = timezone(timedelta(hours=5, minutes=30), "IST")
TWO = Decimal("0.01")


def money(x: Decimal | float | int) -> Decimal:
    return Decimal(str(x)).quantize(TWO, rounding=ROUND_HALF_UP)


def now_utc() -> datetime:
    return datetime.now(UTC)


def today_ist() -> date:
    return datetime.now(IST).date()


def ist_day_bounds(d: date) -> tuple[datetime, datetime]:
    start = datetime(d.year, d.month, d.day, tzinfo=IST)
    return start, start + timedelta(days=1)


# ---------- area ----------
def to_acres(value: Decimal | float, unit: str, bigha_to_acre: Decimal | float) -> Decimal:
    v = Decimal(str(value))
    if v <= 0:
        raise ValueError("area must be positive")
    if unit == "acre":
        return v.quantize(Decimal("0.001"))
    if unit == "bigha":
        return (v * Decimal(str(bigha_to_acre))).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    raise ValueError("unit must be acre or bigha")


# ---------- travel ----------
def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def travel_minutes(km: float, speed_kmph: float = 25.0, minimum: int = 10) -> int:
    """distance ÷ speed, rounded up to 5 minutes, minimum 10 minutes."""
    raw = km / speed_kmph * 60
    rounded = int(math.ceil(raw / 5.0 - 1e-9) * 5)
    return max(minimum, rounded)


def estimate_job_minutes(unit: str, acres: Decimal, acres_per_hour: Decimal | None, hours_per_acre: Decimal) -> int:
    a = Decimal(str(acres))
    if unit == "hour":
        hours = a * Decimal(str(hours_per_acre))
    else:
        aph = Decimal(str(acres_per_hour or 1))
        hours = a / aph
    mins = int(math.ceil(float(hours) * 60 / 15.0) * 15)
    return max(30, mins)


# ---------- billing ----------
@dataclass
class JobBill:
    qty: Decimal
    unit: str
    gross: Decimal
    discount: Decimal
    amount: Decimal


def bill_job(unit: str, rate: Decimal, meter_start: Decimal | None, meter_end: Decimal | None,
             acres_covered: Decimal | None, stuck_minutes: int, discount_pct: Decimal,
             bill_stuck_time: bool = False) -> JobBill:
    rate = Decimal(str(rate))
    if unit == "hour":
        hours = Decimal(str(meter_end)) - Decimal(str(meter_start))
        if hours < 0:
            raise ValueError("meter_end < meter_start")
        if not bill_stuck_time:
            hours -= Decimal(stuck_minutes) / Decimal(60)
        qty = max(Decimal(0), hours).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    elif unit == "acre":
        qty = Decimal(str(acres_covered or 0)).quantize(Decimal("0.001"))
    else:
        raise ValueError("unsupported unit")
    gross = money(qty * rate)
    disc = money(gross * Decimal(str(discount_pct)) / 100)
    return JobBill(qty=qty, unit=unit, gross=gross, discount=disc, amount=money(gross - disc))


def acre_mismatch(covered: Decimal, saved: Decimal, threshold_pct: Decimal | float = 15) -> bool:
    saved = Decimal(str(saved))
    if saved <= 0:
        return False
    return abs(Decimal(str(covered)) - saved) / saved * 100 > Decimal(str(threshold_pct))


# ---------- small tools ----------
@dataclass
class ToolSettlement:
    late_days: int
    rent: Decimal
    late_amount: Decimal
    deposit_deducted: Decimal
    deposit_refund: Decimal
    excess_damage: Decimal


def settle_tool(planned_days: int, due: date, returned: date, rate_per_day: Decimal, late_fee_per_day: Decimal,
                deposit: Decimal, damage: Decimal) -> ToolSettlement:
    late_days = max(0, (returned - due).days)
    rent = money(Decimal(planned_days) * Decimal(str(rate_per_day)))
    late = money(Decimal(late_days) * Decimal(str(late_fee_per_day)))
    damage = money(damage)
    deposit = money(deposit)
    deducted = min(damage, deposit)
    return ToolSettlement(late_days, rent, late, deducted, money(deposit - deducted), money(damage - deducted))


# ---------- maintenance ----------
def service_status(engine_hours: Decimal, last_service: Decimal, interval: Decimal) -> tuple[str, Decimal]:
    """Returns (ok|due_soon|due, hours_since_service)."""
    since = Decimal(str(engine_hours)) - Decimal(str(last_service))
    interval = Decimal(str(interval))
    if since >= interval:
        return "due", since
    if since >= interval * Decimal("0.9"):
        return "due_soon", since
    return "ok", since


# ---------- OTP ----------
OTP_TTL = timedelta(minutes=10)
OTP_MAX_ATTEMPTS = 5


def new_otp() -> str:
    return f"{secrets.randbelow(10000):04d}"


def hash_otp(otp: str, secret: str, salt: str) -> str:
    return hmac.new(secret.encode(), f"{salt}:{otp}".encode(), hashlib.sha256).hexdigest()


def check_otp(otp: str, stored_hash: str | None, expires_at: datetime | None, attempts: int,
              secret: str, salt: str, now: datetime | None = None) -> str:
    """Returns ok | invalid | expired | locked."""
    now = now or now_utc()
    if not stored_hash or not expires_at:
        return "expired"
    if attempts >= OTP_MAX_ATTEMPTS:
        return "locked"
    if now > expires_at:
        return "expired"
    return "ok" if hmac.compare_digest(hash_otp(otp, secret, salt), stored_hash) else "invalid"


# ---------- loans ----------
def emi_amount(principal: Decimal, annual_rate_pct: Decimal, months: int) -> Decimal:
    p, r = Decimal(str(principal)), Decimal(str(annual_rate_pct)) / 1200
    if r == 0:
        return money(p / months)
    f = (1 + r) ** months
    return money(p * r * f / (f - 1))


def add_months(d: date, n: int) -> date:
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    last = [31, 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return date(y, m, min(d.day, last[m - 1]))


def aging_bucket(days: int) -> str:
    if days <= 30:
        return "0_30"
    if days <= 60:
        return "31_60"
    return "60_plus"
