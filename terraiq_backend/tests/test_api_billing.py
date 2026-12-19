from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select

from app.models import CronRun, JobLog, Notification, PaymentPromise
from app.services.billing import send_dues_reminders
from app.services.calc import now_utc, today_ist
from app.services.cron import run_daily
from tests.conftest import make_user
from tests.helpers import world
from tests.test_api_jobs import make_booking


async def confirmed_job(db, w, op, service="rotavator", machine="t1", qty="3", amount="3000"):
    b = await make_booking(db, w, op, service, machine)
    b.status = "completed"
    j = JobLog(booking_id=b.id, operator_id=op.id, machine_id=b.machine_id, status="confirmed", started_at=now_utc(),
               meter_start=Decimal(100), meter_end=Decimal(103), ended_at=now_utc(), billable_qty=Decimal(qty),
               amount=Decimal(amount), confirmed_at=now_utc(), confirmed_via="farmer_otp")
    db.add(j)
    await db.flush()
    return j


async def test_invoice_numbering_payments_pdf_and_void(client, db, staff):
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    await confirmed_job(db, w, op)
    op2, _ = await make_user(db, "operator", "hi")
    await confirmed_job(db, w, op2, "harvester", "hv", qty="3", amount="5400")  # 10 % group discount on 6000
    _, h = staff
    r = await client.get("/api/v1/billing/unbilled", headers=h)
    assert any(x["farmer_id"] == w["farmer"].id for x in r.json()["items"])
    r = await client.post("/api/v1/invoices", headers=h, json={"farmer_id": w["farmer"].id})
    assert r.status_code == 201, r.text
    inv = r.json()
    assert inv["number"].startswith(f"TIQ-{today_ist().year}-") and len(inv["number"]) == 14
    assert float(inv["total"]) == 8400 and float(inv["discount_total"]) == 600 and float(inv["gst_amount"]) == 0
    again = await client.post("/api/v1/invoices", headers=h, json={"farmer_id": w["farmer"].id})
    assert again.status_code == 409 and again.json()["code"] == "nothing_to_bill"
    pdf = await client.get(f"/api/v1/invoices/{inv['id']}/pdf", headers=h)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    upi_no_ref = await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h, json={"amount": 100, "method": "upi"})
    assert upi_no_ref.status_code == 422
    over = await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h, json={"amount": 9000, "method": "cash"})
    assert over.status_code == 422 and over.json()["code"] == "overpayment"
    r = await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h, json={"amount": 4000, "method": "cash"})
    assert r.json()["status"] == "partial"
    r = await client.post(f"/api/v1/invoices/{inv['id']}/void", headers=h, json={"reason": "Wrong lines"})
    assert r.status_code == 409  # money already received
    r = await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=h,
                          json={"amount": 4400, "method": "upi", "reference": "UTR123"})
    assert r.json()["status"] == "paid" and float(r.json()["balance"]) == 0
    sms = (await db.execute(select(Notification).where(Notification.farmer_id == w["farmer"].id,
                                                       Notification.template.in_(("bill_generated", "payment_received"))))).scalars().all()
    assert len(sms) == 3


async def test_dues_reminders_respect_interval_and_promise(client, db, staff):
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    await confirmed_job(db, w, op)
    _, h = staff
    inv = (await client.post("/api/v1/invoices", headers=h, json={"farmer_id": w["farmer"].id})).json()
    t = today_ist()
    r = await client.get("/api/v1/dues", headers=h)
    assert float(r.json()["total"]) >= 3000
    count = lambda: db.execute(select(Notification).where(Notification.farmer_id == w["farmer"].id,  # noqa: E731
                                                          Notification.template == "dues_reminder"))
    await send_dues_reminders(db, t, 7)
    await send_dues_reminders(db, t + timedelta(days=3), 7)
    assert len((await count()).scalars().all()) == 1
    r = await client.post(f"/api/v1/invoices/{inv['id']}/promise", headers=h,
                          json={"promised_date": (t + timedelta(days=20)).isoformat(), "note": "After mandi"})
    assert r.status_code == 200
    await send_dues_reminders(db, t + timedelta(days=8), 7)
    assert len((await count()).scalars().all()) == 1  # promise ahead → no nagging
    await send_dues_reminders(db, t + timedelta(days=21), 7)
    assert len((await count()).scalars().all()) == 2


async def test_cron_daily_is_idempotent_and_secret_protected(client, db):
    w = await world(db)
    day = today_ist() + timedelta(days=4000)  # a day no real run will use
    db.add(PaymentPromise(farmer_id=w["farmer"].id, promised_date=day - timedelta(days=1), status="open"))
    await db.flush()
    r = await client.post("/api/v1/cron/daily", headers={"X-Cron-Secret": "wrong"})
    assert r.status_code == 403 and r.json()["code"] == "cron_forbidden"
    first = await run_daily(db, day)
    second = await run_daily(db, day)
    assert first["already_ran"] is False and second["already_ran"] is True
    assert first["summary"]["broken_promises"] >= 1
    runs = (await db.execute(select(CronRun).where(CronRun.run_date == day))).scalars().all()
    assert len(runs) == 1 and runs[0].status == "done"


async def test_payroll_loans_subsidy(client, db, owner):
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    await confirmed_job(db, w, op)
    _, h = owner
    t = today_ist()
    r = await client.post("/api/v1/payroll", headers=h, json={"period_from": t.isoformat(), "period_to": t.isoformat()})
    assert r.status_code == 201, r.text
    item = next(i for i in r.json()["items"] if i["operator_id"] == op.id)
    assert float(item["hours"]) == 3 and float(item["amount"]) == 450
    clash = await client.post("/api/v1/payroll", headers=h, json={"period_from": t.isoformat(), "period_to": t.isoformat()})
    assert clash.status_code == 409
    r = await client.post("/api/v1/loans", headers=h, json={"machine_id": w["t1"].id, "lender": "SBI", "principal": 800000,
                                                            "annual_rate_pct": 10, "tenure_months": 48,
                                                            "start_date": t.isoformat()})
    assert r.status_code == 201 and len(r.json()["emis"]) == 48 and 20200 < float(r.json()["emi_amount"]) < 20400
    eid = r.json()["emis"][0]["id"]
    assert (await client.post(f"/api/v1/emis/{eid}/pay", headers=h)).json()["status"] == "paid"
    r = await client.post("/api/v1/subsidies", headers=h, json={"machine_id": w["hv"].id, "scheme": "SMAM 2026",
                                                                "machine_cost": 2500000, "applied_on": t.isoformat()})
    assert float(r.json()["claim_amount"]) == 1000000
    sid = r.json()["id"]
    bad = await client.post(f"/api/v1/subsidies/{sid}/status", headers=h, json={"status": "received"})
    assert bad.status_code == 409
    r = await client.post(f"/api/v1/subsidies/{sid}/status", headers=h, json={"status": "under_review"})
    assert r.json()["status"] == "under_review" and "under_review" in r.json()["status_dates"]
