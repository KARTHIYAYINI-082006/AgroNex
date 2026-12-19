async def test_login_and_roles(client, owner, staff):
    u, _ = owner
    r = await client.post("/api/v1/auth/login", json={"login": u.phone, "password": "test-pass-123"})
    assert r.status_code == 200 and r.json()["user"]["role"] == "owner"
    bad = await client.post("/api/v1/auth/login", json={"login": u.phone, "password": "nope"})
    assert bad.status_code == 401 and bad.json()["code"] == "bad_credentials" and bad.json()["message_hi"]
    _, sh = staff
    r = await client.put("/api/v1/settings", json={"values": {"travel_speed_kmph": 30}}, headers=sh)
    assert r.status_code == 403 and r.json()["code"] == "forbidden"


async def test_masters_crud(client, owner):
    _, h = owner
    r = await client.post("/api/v1/villages", headers=h, json={
        "name_en": "Testgaon-xyz", "name_hi": "टेस्टगाँव", "bigha_to_acre": 0.625, "lat": 22.75, "lng": 75.85})
    assert r.status_code == 201, r.text
    r = await client.post("/api/v1/machines", headers=h, json={
        "code": "TST-T1", "name": "Test tractor", "type": "tractor", "engine_hours": 240, "last_service_engine_hours": 0})
    assert r.status_code == 201 and r.json()["service_state"] == "due_soon"
    r = await client.put("/api/v1/settings", headers=h, json={"values": {"travel_speed_kmph": 30}})
    assert r.status_code == 200 and r.json()["travel_speed_kmph"] == 30
    r = await client.put("/api/v1/settings", headers=h, json={"values": {"bogus": 1}})
    assert r.status_code == 422
