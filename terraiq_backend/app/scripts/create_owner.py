"""Interactive: python -m app.scripts.create_owner"""
import asyncio
import getpass

from sqlalchemy import or_, select

from app.db import SessionLocal, engine
from app.models import User
from app.schemas import clean_phone
from app.security import hash_password


async def main() -> None:
    name = input("Owner name: ").strip()
    phone = clean_phone(input("Phone (10 digits): ").strip())
    email = input("Email (optional): ").strip().lower() or None
    pw = getpass.getpass("Password (min 8 chars): ")
    if len(pw) < 8 or pw != getpass.getpass("Repeat password: "):
        raise SystemExit("Passwords must match and be at least 8 characters.")
    async with SessionLocal() as db:
        exists = (await db.execute(select(User).where(or_(User.phone == phone, User.email == email)))).scalar_one_or_none()
        if exists:
            raise SystemExit("A user with this phone/email already exists.")
        db.add(User(name=name, phone=phone, email=email, role="owner", preferred_language="en",
                    password_hash=hash_password(pw)))
        await db.commit()
    await engine.dispose()
    print("Owner created.")


if __name__ == "__main__":
    asyncio.run(main())
