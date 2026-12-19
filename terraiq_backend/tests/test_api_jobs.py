import re

import pytest
from sqlalchemy import select

from app.models import Booking, BookingRequest, Notification
from app.services import storage
from tests.conftest import make_user
from tests.helpers import world
from tests.test_api_bookings import at


@pytest.fixture(autouse=True)
def _fake_upload(monkeypatch):
    async def fake(file, kind, folder):
        return f"https://res.cloudinary.com/demo/{folder}/test.jpg"

    monkeypatch.setattr(storage, "upload_file", fake)


async def make_booking(db, w, op, service="rotavator", machine="t1", implement=None):
    s = w["svc"][service]
    b = Booking(farmer_id=w["farmer"].id, field_id=w["field"].id, service_id=s.id, machine_id=w[machine].id,
                implement_id=w[implement].id if implement else None, operator_id=op.id, est_acres=w["field"].area_acres,
                rate=s.rate, discount_pct=10 if service == "harvester" else 0, status="scheduled",
                scheduled_start=at(0, 8), scheduled_end=at(0, 11), blocked_from=at(0, 7, 30), blocked_to=at(0, 11))
    db.add(b)
    await db.flush()
    return b


async def last_otp(db, job_id):
    n = (await db.execute(select(Notification).where(Notification.template == "otp", Notification.entity_id == job_id)
                          .order_by(Notification.id.desc()))).scalars().first()
    return re.search(r"OTP (\d{4})", n.body).group(1)


async def test_operator_job_flow_hourly_with_stuck_time_and_otp(client, db):
    w = await world(db)
    op, h = await make_user(db, "operator", "hi")
    b = await make_booking(db, w, op)
    r = await client.post(f"/api/v1/op/jobs/{b.id}/start", headers=h, json={"meter_start": 120.0})
    assert r.status_code == 200 and r.json()["job"]["status"] == "started"
    bad = await client.post(f"/api/v1/op/jobs/{b.id}/end", headers=h, data={"meter_end": "119"},
                            files={"photo": ("f.jpg", b"x", "image/jpeg")})
    assert bad.status_code == 422 and bad.json()["code"] == "meter_invalid"
    r = await client.post(f"/api/v1/op/jobs/{b.id}/end", headers=h,
                          data={"meter_end": "124.0", "acres_covered": "3.0", "stuck_minutes": "60", "stuck_reason": "Wet black soil"},
                          files={"photo": ("f.jpg", b"x", "image/jpeg")})
    assert r.status_code == 200, r.text
    job = r.json()["job"]
    assert job["status"] == "ended" and float(job["billable_qty"]) == 3.0 and float(job["amount"]) == 3000.0
    otp = await last_otp(db, job["id"])
    wrong = "0000" if otp != "0000" else "1111"
    r = await client.post(f"/api/v1/op/jobs/{b.id}/otp/verify", headers=h, json={"otp": wrong})
    assert r.status_code == 422 and r.json()["code"] == "otp_invalid"
    r = await client.post(f"/api/v1/op/jobs/{b.id}/otp/verify", headers=h, json={"otp": otp})
    assert r.status_code == 200 and r.json()["job"]["status"] == "confirmed" and r.json()["status"] == "completed"


async def test_harvest_confirm_creates_straw_reaper_suggestion(client, db, staff):
    w = await world(db)
    op, h = await make_user(db, "operator", "hi")
    _, sh = staff
    b = await make_booking(db, w, op, "harvester", "hv")
    await client.post(f"/api/v1/op/jobs/{b.id}/start", headers=h, json={"meter_start": 300})
    r = await client.post(f"/api/v1/op/jobs/{b.id}/end", headers=h, data={"meter_end": "302", "acres_covered": "3.6"},
                          files={"photo": ("f.jpg", b"x", "image/jpeg")})
    assert float(r.json()["job"]["amount"]) == 6480.0          # 3.6 × 2000 − 10 % group discount
    assert r.json()["job"]["acre_mismatch"] is True         # 3.6 vs 3.0 saved acres > 15 %
    r = await client.post(f"/api/v1/jobs/{b.id}/staff-confirm", headers=sh, json={"reason": "Farmer's phone is switched off"})
    assert r.status_code == 200 and r.json()["job"]["confirmed_via"] == "staff"
    req = (await db.execute(select(BookingRequest).where(BookingRequest.field_id == w["field"].id,
                                                        BookingRequest.source == "auto_suggestion"))).scalar_one()
    assert req.service_id == w["svc"]["straw_reaper"].id and req.status == "new"
    sms = (await db.execute(select(Notification).where(Notification.template == "straw_reaper",
                                                       Notification.entity_id == req.id))).scalar_one()
    assert "किसान सम्मान निधि" in sms.body


async def test_breakdown_alerts_and_delays_waiting_farmers(client, db):
    w = await world(db)
    op, h = await make_user(db, "operator", "hi")
    await make_user(db, "mechanic", "hi")
    s = w["svc"]["rotavator"]
    b = Booking(farmer_id=w["farmer"].id, field_id=w["field"].id, service_id=s.id, machine_id=w["t2"].id, operator_id=op.id,
                est_acres=3, rate=1000, status="scheduled", scheduled_start=at(1, 9), scheduled_end=at(1, 12),
                blocked_from=at(1, 8, 30), blocked_to=at(1, 12))
    db.add(b)
    await db.flush()
    r = await client.post("/api/v1/breakdowns", headers=h, data={"machine_id": str(w["t2"].id), "description": "Belt snapped"})
    assert r.status_code == 201 and r.json()["affected"] == 1
    await db.refresh(b)
    assert b.status == "delayed"
    alerts = (await db.execute(select(Notification).where(Notification.template == "breakdown_alert"))).scalars().all()
    assert any(n.channel == "in_app" for n in alerts) and any(n.channel == "sms" for n in alerts)
    delay = (await db.execute(select(Notification).where(Notification.template == "delay_breakdown",
                                                         Notification.entity_id == b.id))).scalars().all()
    assert delay
