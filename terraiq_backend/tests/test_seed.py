"""Seed runs on an emptied database inside the rolled-back test transaction (TRUNCATE is transactional)."""
from sqlalchemy import func, select

from app.models import Booking, Invoice, JobLog, Machine, Notification, Setting, User
from app.scripts.seed import seed, wipe
from app.security import create_token
from app.services.calc import service_status


async def test_seed_builds_a_working_demo(client, db):
    await wipe(db)
    out = await seed(db, "demo-pass-123")
    assert out["farmers"] == 80 and out["villages"] == 15 and out["machines"] == 17
    assert (await db.get(Setting, "demo_data")).value["v"] is True
    assert await db.scalar(select(func.count(JobLog.id)).where(JobLog.status == "confirmed")) > 50
    assert await db.scalar(select(func.count(JobLog.id)).where(JobLog.status == "ended")) == 1
    assert await db.scalar(select(func.count(Invoice.id))) > 20
    assert await db.scalar(select(func.count(Booking.id)).where(Booking.status == "scheduled")) == 8
    # every SMS stays in demo while seeded data exists
    assert await db.scalar(select(func.count(Notification.id)).where(Notification.channel == "sms",
                                                                     Notification.status != "demo")) == 0
    h1 = (await db.execute(select(Machine).where(Machine.code == "H-01"))).scalar_one()
    state, since = service_status(h1.engine_hours, h1.last_service_engine_hours, h1.service_interval_hours)
    assert state == "due" and since - h1.service_interval_hours == 80

    owner = (await db.execute(select(User).where(User.role == "owner"))).scalar_one()
    h = {"Authorization": f"Bearer {create_token(owner)}"}
    r = await client.post("/api/v1/auth/login", json={"login": owner.phone, "password": "demo-pass-123"})
    assert r.status_code == 200
    d = (await client.get("/api/v1/dashboard", headers=h, params={"period": "season"})).json()
    assert float(d["income"]["total"]) > 0 and float(d["dues"]["total"]) > 0 and d["requests"]["new"] >= 12
    r = await client.get("/api/v1/queue", headers=h)
    assert r.status_code == 200
    r = await client.get("/api/v1/diesel", headers=h, params={"flagged": "true"})
    assert r.json()["total"] >= 1
    r = await client.post("/api/v1/cron/run-now", headers=h)
    assert r.status_code == 200 and r.json()["summary"]["dues_reminders"] >= 1 and r.json()["summary"]["tool_overdue"] >= 1
