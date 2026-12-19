"""End-to-end smoke test against a RUNNING server with seeded demo data.

    python -m app.scripts.smoke                       # http://localhost:8000
    python -m app.scripts.smoke --base https://api.example.com

Includes the race test: two different requests are booked on the same machine, implement and operator
at the same moment; exactly one must win (201) and the other must get 409. The winning booking is then
cancelled (request goes back to the queue), so the demo data is left as it was.
"""
import argparse
import asyncio
import sys
from datetime import date

import httpx

from app.config import get_settings

DEMO = {"owner": "9000000001", "staff": "9000000002", "operator": "9000000011", "mechanic": "9000000031"}


class Smoke:
    def __init__(self, base: str) -> None:
        self.c = httpx.AsyncClient(base_url=base.rstrip("/") + "/api/v1", timeout=60)
        self.tok: dict[str, dict] = {}
        self.results: list[tuple[str, bool, str]] = []

    def ok(self, name: str, cond: bool, info: str = "") -> bool:
        self.results.append((name, bool(cond), info))
        return bool(cond)

    async def run(self) -> bool:
        pw = get_settings().SEED_DEMO_PASSWORD
        async with httpx.AsyncClient(timeout=30) as raw:
            r = await raw.get(str(self.c.base_url).removesuffix("/api/v1/").removesuffix("/api/v1") + "/health")
        self.ok("health", r.status_code == 200 and r.json().get("db") == "ok", r.text[:80])
        for role, phone in DEMO.items():
            r = await self.c.post("/auth/login", json={"login": phone, "password": pw})
            if self.ok(f"login {role}", r.status_code == 200, str(r.status_code)):
                self.tok[role] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        bad = await self.c.post("/auth/login", json={"login": DEMO["staff"], "password": "wrong-password"})
        self.ok("bad password rejected", bad.status_code == 401 and "message_hi" in bad.json())
        if len(self.tok) < 4:
            return False
        o, s = self.tok["owner"], self.tok["staff"]

        # ---- race: two bookings for one machine slot ----
        q = (await self.c.get("/requests", headers=s, params={"status": "new", "page_size": 100})).json()["items"]
        cands = [x for x in q if x.get("field_id") and x.get("service_id")]
        by_svc: dict[int, list] = {}
        for x in cands:
            by_svc.setdefault(x["service_id"], []).append(x)
        pair = next((v[:2] for v in by_svc.values() if len(v) >= 2), None)
        if self.ok("two open requests for one service", pair is not None):
            sug = (await self.c.get(f"/requests/{pair[0]['id']}/suggest", headers=s)).json()
            if self.ok("suggest slot", isinstance(sug, dict) and "start" in sug):
                g = sug
                body = lambda rid: {"request_id": rid, "start": g["start"], "machine_id": g["machine_id"],  # noqa: E731
                                    "implement_id": g["implement_id"], "operator_id": g["operator_id"],
                                    "override_reason": "Smoke test: simultaneous booking race"}
                r1, r2 = await asyncio.gather(self.c.post("/bookings", headers=o, json=body(pair[0]["id"])),
                                              self.c.post("/bookings", headers=o, json=body(pair[1]["id"])))
                codes = sorted([r1.status_code, r2.status_code])
                loser = r1 if r1.status_code == 409 else r2
                self.ok("race: exactly one booking wins, other gets 409", codes == [201, 409],
                        f"{codes} {loser.json().get('code') if loser.status_code == 409 else ''}")
                win = r1 if r1.status_code == 201 else r2 if r2.status_code == 201 else None
                if win is not None:
                    c = await self.c.post(f"/bookings/{win.json()['id']}/cancel", headers=s,
                                          json={"reason": "Smoke test clean-up", "requeue": True})
                    self.ok("cancel + requeue", c.status_code == 200, str(c.status_code))

        # ---- the rest of the year, read-only ----
        checks = [("staff", "/counters"), ("staff", f"/board?on={date.today().isoformat()}"), ("staff", "/bookings"), ("staff", "/farmers"),
                  ("staff", "/tool-checkouts"), ("staff", "/billing/unbilled"), ("staff", "/invoices"), ("staff", "/dues"),
                  ("staff", "/diesel/report"), ("staff", "/maintenance/service-due"), ("staff", "/notifications"),
                  ("owner", "/dashboard?period=season"), ("owner", "/reports/machines"), ("owner", "/loans"),
                  ("owner", "/subsidies"), ("owner", "/audit-log"), ("operator", "/op/jobs"), ("mechanic", "/breakdowns"),
                  ("mechanic", "/spare-parts")]
        for role, path in checks:
            r = await self.c.get(path, headers=self.tok[role])
            self.ok(f"GET {path} as {role}", r.status_code == 200, str(r.status_code))
        r = await self.c.get("/dashboard", headers=s)
        self.ok("staff blocked from owner dashboard", r.status_code == 403)
        f = (await self.c.get("/farmers", headers=s, params={"page_size": 1})).json()["items"]
        if f:
            full = (await self.c.get(f"/farmers/{f[0]['id']}", headers=s)).json()
            r = await self.c.get(f"/public/status/{full['status_token']}")
            self.ok("farmer status page (no login)", r.status_code == 200 and "total_due" in r.json())
        inv = (await self.c.get("/invoices", headers=s, params={"page_size": 1})).json()["items"]
        if inv:
            r = await self.c.get(f"/invoices/{inv[0]['id']}/pdf", headers=s)
            self.ok("bill PDF", r.content[:4] == b"%PDF")
        r = await self.c.get("/reports/jobs", headers=o, params={"format": "csv"})
        self.ok("CSV export", r.status_code == 200 and "text/csv" in r.headers.get("content-type", ""))
        return all(x[1] for x in self.results)


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000")
    args = ap.parse_args()
    if not get_settings().SEED_DEMO_PASSWORD:
        print("SEED_DEMO_PASSWORD is missing in .env – seed the demo data first.")
        return 2
    sm = Smoke(args.base)
    try:
        good = await sm.run()
    finally:
        await sm.c.aclose()
    for name, passed, info in sm.results:
        print(f"{'PASS' if passed else 'FAIL'}  {name}{('  · ' + info) if info and not passed else ''}")
    print(f"\n{sum(p for _, p, _ in sm.results)}/{len(sm.results)} checks passed")
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
