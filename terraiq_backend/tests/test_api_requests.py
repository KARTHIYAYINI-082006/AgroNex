from sqlalchemy import select

from app.models import Notification
from tests.helpers import world


async def test_missed_call_never_lost_then_converted(client, db, staff):
    w = await world(db)
    _, h = staff
    r = await client.post("/api/v1/requests/missed-call", headers=h, json={"phone": "+91 97000 11122"})
    assert r.status_code == 201 and r.json()["status"] == "callback_pending"
    rid = r.json()["id"]
    c = await client.get("/api/v1/counters", headers=h)
    assert c.json()["open_requests"] >= 1
    # staff calls back and fills details (new farmer + new field in bigha)
    r = await client.patch(f"/api/v1/requests/{rid}", headers=h, json={
        "caller_name": "Shyam", "village_id": w["v2"].id, "service_id": w["svc"]["seed_drill"].id, "crop": "soybean",
        "new_field": {"name": "Nala wala", "size_value": 10, "size_unit": "bigha"}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "new" and body["queue_position"] >= 1 and body["field_acres"] == "4.000"
    sms = (await db.execute(select(Notification).where(Notification.entity_id == rid))).scalars().all()
    assert sms and sms[0].language == "hi" and sms[0].status == "demo"


async def test_returning_farmer_lookup_and_close_needs_reason(client, db, staff):
    w = await world(db)
    _, h = staff
    r = await client.get("/api/v1/farmers/lookup", headers=h, params={"phone": w["farmer"].phone})
    assert r.json()["fields"][0]["area_acres"] == "3.000"
    r = await client.post("/api/v1/requests", headers=h, json={
        "phone": w["farmer"].phone, "source": "call", "field_id": w["field"].id,
        "service_id": w["svc"]["rotavator"].id, "crop": "soybean"})
    assert r.status_code == 201 and r.json()["status"] == "new"
    rid = r.json()["id"]
    bad = await client.post(f"/api/v1/requests/{rid}/close", headers=h, json={"reason": ""})
    assert bad.status_code == 422
    ok = await client.post(f"/api/v1/requests/{rid}/close", headers=h, json={"reason": "Farmer sold the field"})
    assert ok.json()["status"] == "closed"
