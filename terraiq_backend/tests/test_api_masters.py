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


async def test_signup_creates_inactive_account(client, owner):
    import secrets
    phone = "7" + "".join(secrets.choice("0123456789") for _ in range(9))
    body = {"name": "New Operator", "phone": phone, "role": "operator", "password": "join-pass-123"}
    r = await client.post("/api/v1/auth/signup", json=body)
    assert r.status_code == 201, r.text
    # Cannot sign in until the owner activates the account.
    r = await client.post("/api/v1/auth/login", json={"login": phone, "password": "join-pass-123"})
    assert r.status_code == 401
    assert (await client.post("/api/v1/auth/signup", json=body)).status_code == 409
    assert (await client.post("/api/v1/auth/signup", json={**body, "role": "owner"})).status_code == 422
    _, h = owner
    users = (await client.get("/api/v1/users", headers=h, params={"q": phone})).json()["items"]
    assert users[0]["active"] is False
    assert (await client.patch(f"/api/v1/users/{users[0]['id']}", headers=h, json={"active": True})).status_code == 200
    r = await client.post("/api/v1/auth/login", json={"login": phone, "password": "join-pass-123"})
    assert r.status_code == 200 and r.json()["user"]["role"] == "operator"


async def test_google_login_rejects_forged_token(client):
    forged = "eyJhbGciOiJSUzI1NiIsImtpZCI6ImJhZCJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl"
    r = await client.post("/api/v1/auth/google", json={"id_token": forged})
    assert r.status_code == 401 and r.json()["code"] == "google_invalid"
    body = {"name": "No Secret", "phone": "7000000001", "role": "staff"}
    assert (await client.post("/api/v1/auth/signup", json=body)).status_code == 422
