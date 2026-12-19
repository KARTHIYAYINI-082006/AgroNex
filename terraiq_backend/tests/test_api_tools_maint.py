from datetime import timedelta

from app.models import Breakdown, SparePart, Tool, ToolCheckout
from app.services.calc import now_utc
from tests.conftest import make_user
from tests.helpers import RND, world


async def test_tool_checkout_late_and_damage_above_deposit(client, db, staff):
    w = await world(db)
    _, h = staff
    tool = Tool(code=f"BS-{RND()}", type="battery_sprayer", name="Sprayer")
    db.add(tool)
    await db.flush()
    r = await client.post("/api/v1/tool-checkouts", headers=h, data={
        "tool_id": str(tool.id), "farmer_id": str(w["farmer"].id), "planned_days": "2", "out_condition": "Good, tank OK"})
    assert r.status_code == 201, r.text
    cid = r.json()["id"]
    again = await client.post("/api/v1/tool-checkouts", headers=h, data={
        "tool_id": str(tool.id), "farmer_id": str(w["farmer"].id), "planned_days": "1", "out_condition": "Fine"})
    assert again.status_code == 409 and again.json()["code"] == "tool_busy"
    co = await db.get(ToolCheckout, cid)
    co.due_date = co.due_date - timedelta(days=5)  # simulate: brought back 3 days late (2 planned + 3)
    await db.flush()
    r = await client.post(f"/api/v1/tool-checkouts/{cid}/checkin", headers=h, data={
        "in_condition": "Cracked tank", "damage_charge": "1200", "tool_status": "damaged"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["late_days"] == 3 and float(d["late_amount"]) == 900 and float(d["rent_amount"]) == 600
    assert float(d["deposit_deducted"]) == 1000 and float(d["deposit_refund"]) == 0 and float(d["excess_damage"]) == 200


async def test_repair_uses_parts_and_fixes_breakdown(client, db):
    w = await world(db)
    mech, h = await make_user(db, "mechanic", "hi")
    part = SparePart(name="Harvester belt", part_no=f"HB-{RND()}", machine_type="harvester", qty=2, min_qty=2, unit_cost=3500)
    db.add(part)
    w["hv"].status = "breakdown"
    bd = Breakdown(machine_id=w["hv"].id, description="Belt snapped", status="reported", reported_at=now_utc())
    db.add(bd)
    await db.flush()
    r = await client.post(f"/api/v1/breakdowns/{bd.id}/status", headers=h, json={"status": "acknowledged"})
    assert r.json()["status"] == "acknowledged"
    too_many = await client.post("/api/v1/maintenance/records", headers=h, json={
        "machine_id": w["hv"].id, "kind": "repair", "description": "Replace belt", "parts": [{"part_id": part.id, "qty": 5}]})
    assert too_many.status_code == 409 and too_many.json()["code"] == "insufficient_stock"
    r = await client.post("/api/v1/maintenance/records", headers=h, json={
        "machine_id": w["hv"].id, "kind": "repair", "description": "Replace belt", "labour_cost": 500,
        "parts": [{"part_id": part.id, "qty": 1}], "breakdown_id": bd.id})
    assert r.status_code == 201 and float(r.json()["total_cost"]) == 4000
    await db.refresh(part)
    await db.refresh(w["hv"])
    await db.refresh(bd)
    assert part.qty == 1 and w["hv"].status == "available" and bd.status == "fixed"
    due = await client.get("/api/v1/maintenance/checklist", headers=h)
    assert any(p["id"] == part.id for p in due.json()["parts"])
