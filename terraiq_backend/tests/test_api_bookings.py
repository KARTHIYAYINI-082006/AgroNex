from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.errors import is_exclusion_violation
from app.models import Booking
from app.services.calc import IST
from tests.conftest import make_user
from tests.helpers import world


def at(days: int, hh: int, mm: int = 0) -> datetime:
    return datetime.combine(datetime.now(IST).date() + timedelta(days=days), time(hh, mm), IST)


async def test_db_rejects_overlapping_booking(db):
    """HARD RULE enforced by PostgreSQL: EXCLUDE USING gist — even if the service layer is bypassed."""
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    common = dict(farmer_id=w["farmer"].id, field_id=w["field"].id, service_id=w["svc"]["rotavator"].id,
                  machine_id=w["t1"].id, operator_id=op.id, est_acres=Decimal(3), rate=Decimal(1000), status="scheduled")
    db.add(Booking(**common, scheduled_start=at(3, 8), scheduled_end=at(3, 11), blocked_from=at(3, 7, 30), blocked_to=at(3, 11)))
    await db.flush()
    with pytest.raises(IntegrityError) as ei:
        async with db.begin_nested():
            db.add(Booking(**common, scheduled_start=at(3, 10), scheduled_end=at(3, 12), blocked_from=at(3, 9, 45), blocked_to=at(3, 12)))
            await db.flush()
    assert is_exclusion_violation(ei.value)
    # a cancelled booking does not block the slot
    async with db.begin_nested():
        db.add(Booking(**common | {"status": "cancelled"}, scheduled_start=at(3, 10), scheduled_end=at(3, 12),
                       blocked_from=at(3, 9, 45), blocked_to=at(3, 12)))
        await db.flush()


async def new_request(client, h, w, service="rotavator", date_=None):
    r = await client.post("/api/v1/requests", headers=h, json={
        "phone": w["farmer"].phone, "source": "call", "field_id": w["field"].id,
        "service_id": w["svc"][service].id, "crop": "soybean", "preferred_date": date_})
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def test_book_clash_409_and_suggest(client, db, staff):
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    _, h = staff
    d = (datetime.now(IST).date() + timedelta(days=5)).isoformat()
    r1 = await new_request(client, h, w, date_=d)
    ok = await client.post("/api/v1/bookings", headers=h, json={
        "request_id": r1, "start": at(5, 9).isoformat(), "machine_id": w["t1"].id, "operator_id": op.id})
    assert ok.status_code == 201, ok.text
    b = ok.json()
    assert b["travel_minutes"] >= 10 and b["est_acres"] == "3.000"
    r2 = await new_request(client, h, w, date_=d)
    clash = await client.post("/api/v1/bookings", headers=h, json={
        "request_id": r2, "start": at(5, 10).isoformat(), "machine_id": w["t1"].id, "operator_id": op.id})
    assert clash.status_code == 409 and clash.json()["code"] == "booking_clash" and clash.json()["message_hi"]
    sug = await client.get(f"/api/v1/requests/{r2}/suggest", headers=h)
    assert sug.status_code == 200 and sug.json() is not None
    s = sug.json()
    start = datetime.fromisoformat(s["start"])
    assert s["machine_id"] != w["t1"].id or start >= datetime.fromisoformat(b["scheduled_end"])


async def test_queue_jump_blocked_and_rain_shift(client, db, staff):
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    _, h = staff
    d = (datetime.now(IST).date() + timedelta(days=6)).isoformat()
    first = await new_request(client, h, w, "rotavator", d)
    second = await new_request(client, h, w, "rotavator", d)
    jump = await client.post("/api/v1/bookings", headers=h, json={
        "request_id": second, "start": at(6, 9).isoformat(), "machine_id": w["t1"].id, "operator_id": op.id})
    assert jump.status_code == 409 and jump.json()["code"] == "queue_jump"
    ok = await client.post("/api/v1/bookings", headers=h, json={
        "request_id": first, "start": at(6, 9).isoformat(), "machine_id": w["t1"].id, "operator_id": op.id})
    assert ok.status_code == 201
    shift = await client.post("/api/v1/bookings/shift", headers=h, json={"date": d, "days": 1, "reason": "Heavy rain"})
    assert shift.status_code == 200 and ok.json()["id"] in shift.json()["moved"]
    moved = await client.get(f"/api/v1/bookings/{ok.json()['id']}", headers=h)
    assert datetime.fromisoformat(moved.json()["scheduled_start"]).astimezone(IST).date().isoformat() > d


async def test_cancel_requeue_or_close(client, db, owner):
    """Cancel + requeue puts the request back in the queue; cancel without requeue closes it with the reason."""
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    _, h = owner  # the owner may book out of queue order (with a reason); earlier seeded requests are waiting
    d = (datetime.now(IST).date() + timedelta(days=6)).isoformat()
    for requeue, hour, want in ((True, 8, "new"), (False, 13, "closed")):
        rid = await new_request(client, h, w, date_=d)
        b = await client.post("/api/v1/bookings", headers=h, json={
            "request_id": rid, "start": at(6, hour).isoformat(), "machine_id": w["t1"].id, "operator_id": op.id,
            "override_reason": "test"})
        assert b.status_code == 201, b.text
        c = await client.post(f"/api/v1/bookings/{b.json()['id']}/cancel", headers=h,
                              json={"reason": "Farmer changed plans", "requeue": requeue})
        assert c.status_code == 200 and c.json()["status"] == "cancelled"
        req = (await client.get(f"/api/v1/requests/{rid}", headers=h)).json()
        assert req["status"] == want
        if not requeue:
            assert req["close_reason"] == "Farmer changed plans"
