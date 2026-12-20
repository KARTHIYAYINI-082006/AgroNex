"""Builders for integration tests (all inside the rolled-back test transaction)."""
import secrets
from decimal import Decimal

from sqlalchemy import update

from app.models import BookingRequest, Farmer, Field, Machine, Service, Village

RND = lambda: secrets.token_hex(3)  # noqa: E731


async def world(db):
    """A tiny fleet: 2 villages, services, 2 tractors, 1 seed drill, 1 harvester, 1 reaper, a farmer with a field."""
    # Start from an empty queue: requests already waiting in the shared database would otherwise make every
    # booking here a "queue jump". This runs inside the test transaction, which is rolled back afterwards.
    await db.execute(update(BookingRequest).where(BookingRequest.status.in_(("new", "callback_pending")))
                     .values(status="closed"))
    v1 = Village(name_en=f"Alpha-{RND()}", name_hi="अल्फ़ा", bigha_to_acre=Decimal("0.25"), lat=Decimal("22.72"), lng=Decimal("75.86"))
    v2 = Village(name_en=f"Beta-{RND()}", name_hi="बीटा", bigha_to_acre=Decimal("0.4"), lat=Decimal("22.85"), lng=Decimal("75.75"))
    db.add_all([v1, v2])
    await db.flush()
    svc = {}
    for code, unit, rate, mt, it, aph, dep, late in [
        ("rotavator", "hour", 1000, "tractor", None, None, 0, 0),
        ("seed_drill", "acre", 900, "tractor", "seed_drill", Decimal("2.5"), 0, 0),
        ("harvester", "acre", 2000, "harvester", None, Decimal("2"), 0, 0),
        ("straw_reaper", "acre", 1000, "tractor", "straw_reaper", Decimal("2"), 0, 0),
        ("small_tools", "day", 300, None, None, None, 1000, 300),
    ]:
        s = (await db.execute(Service.__table__.select().where(Service.code == code))).first()
        if s:
            svc[code] = await db.get(Service, s.id)
        else:
            obj = Service(code=code, name_en=code.title(), name_hi=code, unit=unit, rate=rate, machine_type=mt,
                          implement_type=it, acres_per_hour=aph, deposit=dep, late_fee_per_day=late)
            db.add(obj)
            await db.flush()
            svc[code] = obj
    t1 = Machine(code=f"T-{RND()}", name="Tractor 1", type="tractor", engine_hours=100, last_service_engine_hours=0)
    t2 = Machine(code=f"T-{RND()}", name="Tractor 2", type="tractor", engine_hours=100, last_service_engine_hours=0)
    sd = Machine(code=f"SD-{RND()}", name="Drill 1", type="seed_drill", engine_hours=0)
    hv = Machine(code=f"H-{RND()}", name="Harvester 1", type="harvester", engine_hours=300, last_service_engine_hours=200)
    sr = Machine(code=f"SR-{RND()}", name="Reaper 1", type="straw_reaper", engine_hours=0)
    db.add_all([t1, t2, sd, hv, sr])
    phone = "8" + "".join(secrets.choice("0123456789") for _ in range(9))
    f = Farmer(name="Ramlal", phone=phone, village_id=v1.id, preferred_language="hi", status_token=secrets.token_urlsafe(16))
    db.add(f)
    await db.flush()
    fl = Field(farmer_id=f.id, village_id=v1.id, name="Main", area_acres=Decimal("3.000"), original_value=12, original_unit="bigha")
    db.add(fl)
    await db.flush()
    return {"v1": v1, "v2": v2, "svc": svc, "t1": t1, "t2": t2, "sd": sd, "hv": hv, "sr": sr, "farmer": f, "field": fl}
