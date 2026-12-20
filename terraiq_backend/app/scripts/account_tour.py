"""Walk the real accounts through one job, end to end, against a RUNNING server.

    python -m app.scripts.account_tour accounts.local.json                          # http://localhost:8000
    python -m app.scripts.account_tour accounts.local.json --base https://<your-api>

Uses the first account of each role in the file (the same file create_accounts reads) and signs in with that role,
just as the sign-in screen does. Everything it writes carries the tag "[Walkthrough]" so you can find it in the app:

  Staff     logs a phone request for an existing farmer, logs a missed call, books the job on the new operator
  Operator  starts the job (meter), ends it (meter, stuck time, field photo), records a diesel fill
  Staff     confirms the finished job for the farmer, with a reason (audited)
  Mechanic  logs a service on the machine that did the job
  Owner     opens the dashboard and the audit log (if an owner account is in the file)
"""
import argparse
import asyncio
import base64
import json
import sys
from datetime import date
from decimal import Decimal
from pathlib import Path

import httpx

TAG = "[Walkthrough]"
# 1×1 PNG, used as the "finished field" photo.
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")


class Tour:
    def __init__(self, base: str) -> None:
        self.c = httpx.AsyncClient(base_url=base.rstrip("/") + "/api/v1", timeout=120)
        self.h: dict[str, dict] = {}
        self.me: dict[str, dict] = {}
        self.ok_count = self.fail_count = 0

    def step(self, who: str, what: str, r: httpx.Response | None = None, good: bool | None = None, info: str = "") -> bool:
        passed = good if good is not None else (r is not None and r.status_code < 300)
        if not passed and r is not None:
            try:
                info = info or f"{r.status_code} {r.json().get('code', '')} {r.json().get('message_en', '')}".strip()
            except ValueError:
                info = info or f"{r.status_code} {r.text[:120]}"
        self.ok_count += passed
        self.fail_count += not passed
        print(f"{'OK  ' if passed else 'FAIL'} {who:<9} {what}{('  · ' + info) if info else ''}")
        return passed

    async def login(self, a: dict) -> bool:
        r = await self.c.post("/auth/login", json={"login": a["email"] or a["phone"], "password": a["password"], "role": a["role"]})
        if self.step(a["role"], f"signs in as {a['role']} ({a['email'] or a['phone']})", r):
            self.h[a["role"]] = {"Authorization": f"Bearer {r.json()['access_token']}"}
            self.me[a["role"]] = r.json()["user"]
            return True
        return False

    async def run(self, accounts: list[dict]) -> None:
        first = {}
        for a in accounts:
            first.setdefault(a["role"], a)
        for a in first.values():
            await self.login(a)
        s, o, m, w = (self.h.get(k) for k in ("staff", "operator", "mechanic", "owner"))
        desk = s or w
        if not desk:
            print("No staff or owner account signed in; nothing more to do.")
            return
        desk_who = "staff" if s else "owner"

        # ---- staff: a phone request and a missed call ----
        farmers = (await self.c.get("/farmers", headers=desk, params={"page_size": 100})).json()["items"]
        farmer = next((f for f in farmers if f.get("phone") and f.get("fields")), None)
        services = (await self.c.get("/services", headers=desk)).json()
        svc = next((x for x in services if x["active"] and x["unit"] == "hour" and x["machine_type"] == "tractor"
                    and not x["implement_type"]), None) or next((x for x in services if x["active"] and x["unit"] == "hour"), None)
        if not self.step(desk_who, "finds a farmer with a saved field and an hourly tractor service", good=bool(farmer and svc)):
            return
        field = farmer["fields"][0]
        r = await self.c.post("/requests", headers=desk, json={
            "phone": farmer["phone"], "source": "call", "farmer_id": farmer["id"], "field_id": field["id"],
            "service_id": svc["id"], "preferred_date": date.today().isoformat(), "time_window": "any",
            "notes": f"{TAG} phone request logged by {self.me[desk_who]['name']}"})
        if not self.step(desk_who, f"logs a phone request: {farmer['name']}, field '{field['name']}', {svc['name_en']}", r):
            return
        req = r.json()
        r = await self.c.post("/requests/missed-call", headers=desk, json={"phone": farmer["phone"], "caller_name": f"{TAG} {farmer['name']}"})
        self.step(desk_who, "logs a missed call (shows under 'Call back')", r)

        # ---- staff books the job, on the new operator if there is one ----
        r = await self.c.get(f"/requests/{req['id']}/suggest", headers=desk)
        sug = r.json() if r.status_code == 200 else None
        if not self.step(desk_who, "asks for the next free slot", r, good=bool(sug)):
            return
        op_id = self.me["operator"]["id"] if "operator" in self.me else sug["operator_id"]
        body = {"request_id": req["id"], "start": sug["start"], "machine_id": sug["machine_id"],
                "implement_id": sug["implement_id"], "operator_id": op_id}
        r = await self.c.post("/bookings", headers=desk, json=body)
        if r.status_code == 409 and r.json().get("code") == "queue_jump" and w:
            # Earlier farmers are still waiting for this service; only the owner may book out of turn, with a reason.
            r = await self.c.post("/bookings", headers=w, json={**body, "override_reason": f"{TAG} owner books the walkthrough job out of turn"})
            who = "owner"
        elif r.status_code == 409 and r.json().get("code") == "booking_clash" and op_id != sug["operator_id"]:
            r = await self.c.post("/bookings", headers=desk, json={**body, "operator_id": sug["operator_id"]})
            who = desk_who
        else:
            who = desk_who
        if not self.step(who, f"books the job for {sug['start'][:16].replace('T', ' ')}", r):
            if r.status_code == 409 and r.json().get("code") == "queue_jump":
                print("     Earlier requests for this service are still waiting; add an owner account to the file to book out of turn.")
            return
        booking = r.json()
        machines = {x["id"]: x for x in (await self.c.get("/machines", headers=desk)).json()}
        machine = machines[booking["machine_id"]]

        # ---- operator: start, end with photo, diesel ----
        if o and booking["operator_id"] == self.me["operator"]["id"]:
            day = booking["scheduled_start"][:10]
            jobs = (await self.c.get("/op/jobs", headers=o, params={"day": day})).json()
            self.step("operator", f"sees the job in 'Today's jobs' for {day}", good=any(j["booking_id"] == booking["id"] for j in jobs))
            start = Decimal(str(machine["engine_hours"]))
            r = await self.c.post(f"/op/jobs/{booking['id']}/start", headers=o, json={"meter_start": str(start)})
            if self.step("operator", f"starts the job, meter {start}", r):
                end = start + Decimal("2.5")
                form = {"meter_end": str(end), "stuck_minutes": "20", "stuck_reason": f"{TAG} stuck in wet black soil",
                        "notes": f"{TAG} job done by {self.me['operator']['name']}"}
                if svc["unit"] == "acre":
                    form["acres_covered"] = str(field["area_acres"])
                r = await self.c.post(f"/op/jobs/{booking['id']}/end", headers=o, data=form,
                                      files={"photo": ("field.png", PNG, "image/png")})
                if self.step("operator", f"ends the job, meter {end}, 20 min stuck, field photo (OTP goes to the farmer)", r):
                    r = await self.c.post("/diesel", headers=o, data={"machine_id": str(machine["id"]), "litres": "12",
                                          "amount": "1140", "meter_reading": str(end), "booking_id": str(booking["id"])})
                    self.step("operator", f"records a diesel fill on {machine['code']}: 12 L, Rs 1140", r)
                    r = await self.c.post(f"/jobs/{booking['id']}/staff-confirm", headers=desk,
                                          json={"reason": f"{TAG} farmer confirmed the work on a phone call"})
                    self.step(desk_who, "confirms the job for the farmer (reason is audited); it is now ready to bill", r)
        elif o:
            self.step("operator", "the job went to another operator (your operator was busy then)", good=True)

        # ---- mechanic: service on the same machine ----
        if m:
            r = await self.c.post("/maintenance/records", headers=m, json={
                "machine_id": machine["id"], "kind": "service", "labour_cost": "300",
                "description": f"{TAG} oil, filters and greasing after the job, by {self.me['mechanic']['name']}"})
            self.step("mechanic", f"logs a service on {machine['code']} (labour Rs 300)", r)
            r = await self.c.get("/maintenance/service-due", headers=m)
            self.step("mechanic", f"opens 'Service due' ({len(r.json()) if r.status_code == 200 else '?'} machines)", r)

        # ---- owner: sees it all ----
        if w:
            r = await self.c.get("/dashboard", headers=w, params={"period": "today"})
            self.step("owner", "opens the dashboard", r)
            r = await self.c.get("/audit-log", headers=w, params={"page_size": 10})
            self.step("owner", "opens the audit log (the walkthrough actions are at the top)", r)


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("file", type=Path)
    ap.add_argument("--base", default="http://localhost:8000")
    args = ap.parse_args()
    accounts = json.loads(args.file.read_text(encoding="utf-8"))
    for a in accounts:
        a["email"] = (a.get("email") or "").strip().lower() or None
    t = Tour(args.base)
    try:
        await t.run(accounts)
    finally:
        await t.c.aclose()
    print(f"\n{t.ok_count} steps OK, {t.fail_count} failed")
    return 0 if t.fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
