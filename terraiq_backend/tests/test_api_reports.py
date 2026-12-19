from app.models import Season
from app.services.calc import today_ist
from tests.conftest import make_user
from tests.helpers import world
from tests.test_api_billing import confirmed_job


async def test_dashboard_reports_public_page_and_outbox(client, db, owner, staff):
    w = await world(db)
    op, _ = await make_user(db, "operator", "hi")
    t = today_ist()
    db.add(Season(code="rabi", name_en="Rabi", name_hi="रबी", start_date=t.replace(day=1), end_date=t.replace(day=28)))
    await confirmed_job(db, w, op)
    _, oh = owner
    _, sh = staff
    inv = (await client.post("/api/v1/invoices", headers=sh, json={"farmer_id": w["farmer"].id})).json()
    await client.post(f"/api/v1/invoices/{inv['id']}/payments", headers=sh, json={"amount": 1000, "method": "cash"})

    for period in ("today", "week", "season"):
        r = await client.get("/api/v1/dashboard", headers=oh, params={"period": period})
        assert r.status_code == 200, r.text
    d = (await client.get("/api/v1/dashboard", headers=oh, params={"period": "today"})).json()
    assert float(d["income"]["work"]) >= 3000 and float(d["collected"]) >= 1000
    assert float(d["cost"]["wages"]) >= 450  # 3 meter hours × ₹150
    t1 = next(m for m in d["machines"] if m["machine_id"] == w["t1"].id)
    assert t1["jobs"] == 1 and t1["utilization_pct"] > 0
    assert any(x["farmer_id"] == w["farmer"].id for x in d["dues"]["top"])
    assert (await client.get("/api/v1/dashboard", headers=sh)).status_code == 403  # owner only

    csv = await client.get("/api/v1/reports/jobs", headers=oh, params={"format": "csv"})
    assert csv.status_code == 200 and "text/csv" in csv.headers["content-type"] and "Ramlal" in csv.text
    j = (await client.get("/api/v1/reports/payments", headers=oh)).json()
    assert j["columns"][0] == "Paid at" and any(inv["number"] in r for r in j["rows"])
    assert (await client.get("/api/v1/reports/nope", headers=oh)).status_code == 404

    tok = w["farmer"].status_token
    r = await client.get(f"/api/v1/public/status/{tok}")
    assert r.status_code == 200 and r.json()["farmer"]["name"] == "Ramlal" and float(r.json()["total_due"]) == 2000
    pdf = await client.get(f"/api/v1/public/status/{tok}/invoices/{inv['id']}/pdf")
    assert pdf.content[:4] == b"%PDF"
    assert (await client.get("/api/v1/public/status/not-a-real-token-xxxxxx")).status_code == 404

    r = await client.get("/api/v1/notifications", headers=sh, params={"farmer_id": w["farmer"].id})
    templates = {n["template"] for n in r.json()["items"]}
    assert {"bill_generated", "payment_received"} <= templates
    assert all(n["farmer_name"] == "Ramlal" for n in r.json()["items"])
