import string
from datetime import date, timedelta
from decimal import Decimal as D

import pytest

from app.services import calc
from app.services.ai import VoiceExtraction
from app.services.messaging import SMS_TEMPLATES, render_sms


# ---------- bigha → acre ----------
def test_bigha_to_acre_uses_village_factor():
    assert calc.to_acres(12, "bigha", D("0.25")) == D("3.000")  # the PDF's 12 bigha vs "barely 3 acres"
    assert calc.to_acres(12, "bigha", D("0.625")) == D("7.500")
    assert calc.to_acres(D("2.5"), "acre", D("0.4")) == D("2.500")
    with pytest.raises(ValueError):
        calc.to_acres(0, "bigha", 0.25)
    with pytest.raises(ValueError):
        calc.to_acres(1, "hectare", 0.25)


# ---------- travel ----------
def test_travel_time_rounding_and_minimum():
    assert calc.travel_minutes(0) == 10
    assert calc.travel_minutes(2) == 10          # 4.8 min → 5 → min 10
    assert calc.travel_minutes(10) == 25         # 24 min → 25
    assert calc.travel_minutes(12.5) == 30       # exactly 30
    assert calc.travel_minutes(13) == 35         # 31.2 → 35
    km = calc.haversine_km(22.7196, 75.8577, 22.9676, 75.6950)  # Indore → Depalpur-ish
    assert 30 < km < 35


def test_job_duration_estimate():
    assert calc.estimate_job_minutes("acre", D(5), D("2.5"), D(1)) == 120
    assert calc.estimate_job_minutes("hour", D(3), None, D(1)) == 180
    assert calc.estimate_job_minutes("acre", D("0.2"), D(3), D(1)) == 30  # minimum 30 min


# ---------- billing ----------
def test_hourly_bill_excludes_stuck_time_by_default():
    b = calc.bill_job("hour", D(1000), D("100.0"), D("104.0"), None, 60, D(0))
    assert b.qty == D("3.00") and b.amount == D("3000.00")
    b2 = calc.bill_job("hour", D(1000), D("100.0"), D("104.0"), None, 60, D(0), bill_stuck_time=True)
    assert b2.amount == D("4000.00")


def test_per_acre_bill_and_group_discount():
    b = calc.bill_job("acre", D(900), None, None, D("3.2"), 0, D(0))
    assert b.amount == D("2880.00")
    g = calc.bill_job("acre", D(2000), None, None, D("4"), 0, D(10))
    assert g.gross == D("8000.00") and g.discount == D("800.00") and g.amount == D("7200.00")


def test_meter_must_not_go_backwards():
    with pytest.raises(ValueError):
        calc.bill_job("hour", D(1000), D("10"), D("9"), None, 0, D(0))


def test_acre_mismatch_flag():
    assert calc.acre_mismatch(D("3.0"), D("7.5"))
    assert not calc.acre_mismatch(D("3.3"), D("3.0"))  # 10 %
    assert calc.acre_mismatch(D("3.5"), D("3.0"))      # 16.7 %


# ---------- small tools ----------
def test_tool_settlement_on_time_no_damage():
    s = calc.settle_tool(2, date(2026, 8, 3), date(2026, 8, 3), D(300), D(300), D(1000), D(0))
    assert (s.late_days, s.rent, s.late_amount, s.deposit_refund, s.excess_damage) == (0, D(600), D(0), D(1000), D(0))


def test_tool_settlement_late_and_damage_below_deposit():
    s = calc.settle_tool(2, date(2026, 8, 3), date(2026, 8, 6), D(300), D(300), D(1000), D(400))
    assert s.late_days == 3 and s.late_amount == D(900)   # late days charged on their own
    assert s.rent == D(600)
    assert s.deposit_deducted == D(400) and s.deposit_refund == D(600) and s.excess_damage == D(0)


def test_tool_settlement_damage_above_deposit_goes_to_dues():
    s = calc.settle_tool(1, date(2026, 8, 3), date(2026, 8, 3), D(300), D(300), D(1000), D(1500))
    assert s.deposit_deducted == D(1000) and s.deposit_refund == D(0) and s.excess_damage == D(500)


# ---------- service due ----------
def test_service_due_logic():
    assert calc.service_status(D(1000), D(900), D(250))[0] == "ok"
    assert calc.service_status(D(1125), D(900), D(250))[0] == "due_soon"   # 90 %
    state, since = calc.service_status(D(1230), D(900), D(250))
    assert state == "due" and since == D(330)                              # 80 h overdue as in the PDF


# ---------- OTP ----------
def test_otp_expiry_and_attempts():
    otp, secret, salt = calc.new_otp(), "s3cret", "job-1"
    assert len(otp) == 4 and otp.isdigit()
    h = calc.hash_otp(otp, secret, salt)
    assert otp not in h
    now = calc.now_utc()
    exp = now + calc.OTP_TTL
    assert calc.check_otp(otp, h, exp, 0, secret, salt, now) == "ok"
    wrong = "0000" if otp != "0000" else "1111"
    assert calc.check_otp(wrong, h, exp, 0, secret, salt, now) == "invalid"
    assert calc.check_otp(otp, h, exp, 5, secret, salt, now) == "locked"
    assert calc.check_otp(otp, h, exp, 0, secret, salt, now + timedelta(minutes=11)) == "expired"
    assert calc.check_otp(otp, None, None, 0, secret, salt, now) == "expired"


# ---------- SMS templates ----------
def test_every_sms_template_exists_in_both_languages():
    for name, tpl in SMS_TEMPLATES.items():
        assert set(tpl) == {"hi", "en"}, name
        fields_hi = {f for _, f, _, _ in string.Formatter().parse(tpl["hi"]) if f}
        fields_en = {f for _, f, _, _ in string.Formatter().parse(tpl["en"]) if f}
        assert fields_hi == fields_en, name
        params = dict.fromkeys(fields_en, "X")
        assert render_sms(name, "hi", **params) and render_sms(name, "en", **params)
    assert any("\u0900" <= c <= "\u097f" for c in SMS_TEMPLATES["booking_confirmed"]["hi"])


# ---------- loans / misc ----------
def test_emi_and_aging():
    assert calc.emi_amount(D(120000), D(0), 12) == D("10000.00")
    assert D(21200) < calc.emi_amount(D(1000000), D(10), 60) < D(21300)
    assert calc.add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert [calc.aging_bucket(x) for x in (0, 30, 31, 60, 61)] == ["0_30", "0_30", "31_60", "31_60", "60_plus"]


def test_voice_extraction_validation():
    v = VoiceExtraction.model_validate({"farmer_name": "रामलाल", "phone": "+91 98765 43210", "field_size": 12,
                                        "unit": "बीघा", "crop": "wheat", "service": "seed_drill", "language": "hi"})
    assert v.phone == "9876543210" and v.unit is None and v.service == "seed_drill" and v.field_size == 12
