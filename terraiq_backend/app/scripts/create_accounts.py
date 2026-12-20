"""Create (or update) real user accounts from a local JSON file, and switch off the seeded demo logins.

    python -m app.scripts.create_accounts accounts.local.json                 # create / update the accounts
    python -m app.scripts.create_accounts accounts.local.json --disable-demo  # ...and switch off every @terraiq.demo login

accounts.local.json (git-ignored, never commit it):
    [
      {"name": "Asha Verma", "role": "staff",    "email": "asha@example.com", "phone": "98xxxxxxxx", "password": "..."},
      {"name": "Ravi Kumar", "role": "operator", "email": "ravi@example.com", "phone": "97xxxxxxxx", "password": "...",
       "hourly_pay_rate": 150, "preferred_language": "hi"}
    ]

An account is matched by e-mail, then by phone. If it exists it gets the new name, role and password and is
switched on; otherwise it is created. Demo users are only switched off (active = false), never deleted, so the
seeded history that points at them stays intact and the step can be undone.
"""
import argparse
import asyncio
import json
from decimal import Decimal
from pathlib import Path

from sqlalchemy import or_, select, update

from app.db import SessionLocal, engine
from app.models import User
from app.schemas import clean_phone
from app.scripts.seed import DEMO_EMAIL_DOMAIN
from app.security import hash_password
from app.services.common import audit

ROLES = {"owner", "staff", "operator", "mechanic"}


def _validate(i: int, a: dict) -> dict:
    where = f"entry {i + 1}"
    for k in ("name", "role", "phone", "password"):
        if not str(a.get(k) or "").strip():
            raise SystemExit(f"{where}: '{k}' is required")
    if a["role"] not in ROLES:
        raise SystemExit(f"{where}: role must be one of {sorted(ROLES)}")
    if len(a["password"]) < 8:
        raise SystemExit(f"{where}: password must be at least 8 characters")
    try:
        phone = clean_phone(str(a["phone"]))
    except ValueError as e:
        raise SystemExit(f"{where}: {e}") from e
    email = (a.get("email") or "").strip().lower() or None
    if email and email.endswith("@" + DEMO_EMAIL_DOMAIN):
        raise SystemExit(f"{where}: use a real e-mail, not @{DEMO_EMAIL_DOMAIN}")
    lang = a.get("preferred_language") or ("en" if a["role"] in ("owner", "staff") else "hi")
    if lang not in ("en", "hi"):
        raise SystemExit(f"{where}: preferred_language must be 'en' or 'hi'")
    return {"name": a["name"].strip(), "role": a["role"], "phone": phone, "email": email, "password": a["password"],
            "preferred_language": lang, "hourly_pay_rate": Decimal(str(a.get("hourly_pay_rate") or 0))}


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("file", type=Path)
    ap.add_argument("--disable-demo", action="store_true", help=f"switch off every @{DEMO_EMAIL_DOMAIN} login")
    args = ap.parse_args()
    accounts = [_validate(i, a) for i, a in enumerate(json.loads(args.file.read_text(encoding="utf-8")))]

    async with SessionLocal() as db:
        for a in accounts:
            cond = [User.phone == a["phone"]] + ([User.email == a["email"]] if a["email"] else [])
            found = (await db.execute(select(User).where(or_(*cond)))).scalars().all()
            if len(found) > 1:
                raise SystemExit(f"{a['email'] or a['phone']}: e-mail and phone belong to two different users")
            u = found[0] if found else User()
            created = u.id is None
            u.name, u.role, u.phone, u.email = a["name"], a["role"], a["phone"], a["email"]
            u.preferred_language, u.hourly_pay_rate = a["preferred_language"], a["hourly_pay_rate"]
            u.password_hash, u.active = hash_password(a["password"]), True
            db.add(u)
            await db.flush()
            await audit(db, None, "user.created" if created else "user.updated", "user", u.id,
                        data={"role": u.role, "by": "create_accounts"})
            print(f"{'created' if created else 'updated'}  {u.role:<9} {u.email or '-':<32} {u.phone}")
        if args.disable_demo:
            real_owner = (await db.execute(select(User.id).where(
                User.role == "owner", User.active.is_(True), ~User.email.like(f"%@{DEMO_EMAIL_DOMAIN}")
            ).limit(1))).first()
            if not real_owner:
                raise SystemExit("Refusing --disable-demo: no real owner account would be left to approve users and "
                                 "open the owner screens. Add an entry with role 'owner' first.")
            res = await db.execute(update(User).where(User.email.like(f"%@{DEMO_EMAIL_DOMAIN}"), User.active.is_(True))
                                   .values(active=False))
            print(f"switched off {res.rowcount} demo login(s)")
        await db.commit()
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
