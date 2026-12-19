"""Demo data for Dharti Agri Rentals (TerraIQ).

    python -m app.scripts.seed            # seed once (does nothing if already seeded)
    python -m app.scripts.seed --reset    # wipe ALL data, then seed again
    python -m app.scripts.seed --wipe     # wipe ALL data and stop (before going live)

Demo users get the password from SEED_DEMO_PASSWORD in .env. Phone numbers are fictitious, so the
'demo_data' setting keeps every SMS in demo mode (stored, never sent) until the data is wiped.
"""
import argparse
import asyncio
import random
import secrets
import sys
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import Base, SessionLocal
from app.models import (
    Booking,
    BookingRequest,
    DieselLog,
    Farmer,
    FarmerGroup,
    Field,
    GroupBooking,
    JobLog,
    Loan,
    LoanEmi,
    Machine,
    MaintenancePart,
    MaintenanceRecord,
    OperatorUnavailability,
    PaymentPromise,
    Season,
    Service,
    Setting,
    SparePart,
    SubsidyClaim,
    Tool,
    ToolCheckout,
    User,
    Village,
    VillageTravel,
)
from app.security import hash_password
from app.services.billing import add_payment, create_invoice
from app.services.calc import IST, add_months, emi_amount, money, settle_tool, today_ist
from app.services.common import set_setting

R = random.Random(2026)
D = Decimal

VILLAGES = [  # name_en, name_hi, bigha→acre, lat, lng
    ("Sanwer", "सांवेर", "0.3125", "22.9746", "75.8277"), ("Depalpur", "देपालपुर", "0.3333", "22.8514", "75.5426"),
    ("Hatod", "हातोद", "0.3125", "22.7929", "75.7371"), ("Betma", "बेटमा", "0.3333", "22.6853", "75.6178"),
    ("Gautampura", "गौतमपुरा", "0.3333", "22.9890", "75.5160"), ("Rau", "राऊ", "0.2500", "22.6400", "75.8100"),
    ("Simrol", "सिमरोल", "0.2500", "22.5410", "75.9090"), ("Kampel", "कम्पेल", "0.2750", "22.6190", "75.9970"),
    ("Manpur", "मानपुर", "0.2500", "22.4330", "75.6190"), ("Chandrawatiganj", "चंद्रावतीगंज", "0.3333", "22.9140", "75.6560"),
    ("Ajnod", "अजनोद", "0.2750", "22.6200", "75.8850"), ("Tillor Khurd", "तिल्लोर खुर्द", "0.2750", "22.5980", "75.9560"),
    ("Kshipra", "क्षिप्रा", "0.3125", "22.8190", "75.9510"), ("Banedia", "बनेडिया", "0.3333", "22.7390", "75.6880"),
    ("Pigdamber", "पिगडंबर", "0.2500", "22.6060", "75.7740"),
]
FIRST = ["Ramesh", "Suresh", "Mahesh", "Dinesh", "Mukesh", "Rajendra", "Kailash", "Govind", "Mohan", "Shankar", "Bharat",
         "Lakhan", "Jagdish", "Ramprasad", "Bhagirath", "Omprakash", "Kamal", "Narendra", "Santosh", "Prakash", "Ashok",
         "Vinod", "Hukum", "Badrilal", "Ramlal", "Shivnarayan", "Kanhaiyalal", "Radheshyam", "Gopal", "Devendra",
         "Sita", "Kamla", "Laxmi", "Sunita", "Rekha"]
LAST = ["Patidar", "Choudhary", "Yadav", "Mukati", "Panwar", "Solanki", "Jat", "Malviya", "Chouhan", "Dangi", "Thakur", "Rathore"]


# Fixed demo login phones (fictitious): owner, staff, operators, mechanics.
DEMO_PHONE_LIST = {"owner": ["9000000001"], "staff": ["9000000002", "9000000003"],
                   "operator": [f"90000000{n}" for n in range(11, 21)], "mechanic": ["9000000031", "9000000032"]}
DEMO_PHONES: dict[str, list[str]] = {}
DEMO_EMAIL_DOMAIN = "terraiq.demo"  # not a real domain: mail to it is stored in the outbox, never sent


def at(d: date, h: int, m: int = 0) -> datetime:
    return datetime.combine(d, time(h, m), IST)


class Phones:
    def __init__(self) -> None:
        self.used: set[str] = set()

    def new(self, first: str = "9") -> str:
        while True:
            p = first + "".join(R.choice("0123456789") for _ in range(9))
            if p not in self.used:
                self.used.add(p)
                return p


async def wipe(db: AsyncSession) -> None:
    names = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    await db.execute(text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
    await db.commit()


async def seed(db: AsyncSession, password: str, today: date | None = None) -> dict:
    T = today or today_ist()
    phones = Phones()
    DEMO_PHONES.clear()
    DEMO_PHONES.update({k: list(v) for k, v in DEMO_PHONE_LIST.items()})
    pw = hash_password(password)

    # ---------- settings, villages, seasons, services, groups ----------
    villages = [Village(name_en=n, name_hi=h, district="Indore", bigha_to_acre=D(b), lat=D(la), lng=D(lo)) for n, h, b, la, lo in VILLAGES]
    db.add_all(villages)
    await db.flush()
    depot = villages[0]
    db.add_all([VillageTravel(from_village_id=villages[1].id, to_village_id=villages[4].id, minutes=55),
                VillageTravel(from_village_id=villages[8].id, to_village_id=villages[6].id, minutes=50)])
    for k, v in {"business_name": "Dharti Agri Rentals", "business_phone": "07312400000",
                 "business_address": "Sanwer Road, near Mandi, Indore (M.P.)", "depot_village_id": depot.id,
                 "demo_data": True}.items():
        await set_setting(db, k, v)

    y = T.year if T.month >= 6 else T.year - 1
    db.add_all([Season(code="kharif", name_en=f"Kharif {y}", name_hi=f"खरीफ़ {y}", start_date=date(y, 6, 15), end_date=date(y, 10, 31)),
                Season(code="rabi", name_en=f"Rabi {y}-{(y + 1) % 100:02d}", name_hi=f"रबी {y}-{(y + 1) % 100:02d}",
                       start_date=date(y, 11, 1), end_date=date(y + 1, 3, 31)),
                Season(code="zaid", name_en=f"Zaid {y + 1}", name_hi=f"ज़ायद {y + 1}", start_date=date(y + 1, 4, 1),
                       end_date=date(y + 1, 6, 14))])
    svc = {s.code: s for s in [
        Service(code="rotavator", name_en="Tractor + Rotavator", name_hi="ट्रैक्टर + रोटावेटर", unit="hour", rate=1000,
                machine_type="tractor", acres_per_hour=D("1.0")),
        Service(code="seed_drill", name_en="Seed Drill", name_hi="सीड ड्रिल", unit="acre", rate=900, machine_type="tractor",
                implement_type="seed_drill", acres_per_hour=D("2.5")),
        Service(code="harvester", name_en="Combine Harvester", name_hi="कंबाइन हार्वेस्टर", unit="acre", rate=2000,
                machine_type="harvester", acres_per_hour=D("2.0")),
        Service(code="straw_reaper", name_en="Straw Reaper", name_hi="स्ट्रॉ रीपर", unit="acre", rate=1000,
                machine_type="tractor", implement_type="straw_reaper", acres_per_hour=D("2.0")),
        Service(code="small_tools", name_en="Small Tools", name_hi="छोटे औज़ार", unit="day", rate=300, deposit=1000,
                late_fee_per_day=300),
    ]}
    db.add_all(svc.values())
    groups = [FarmerGroup(name="Sanwer Sarpanch Group", village_id=villages[0].id, leader_name="Bhagirath Patidar",
                          leader_phone=phones.new("9"), discount_pct=10),
              FarmerGroup(name="Depalpur Kisan Club", village_id=villages[1].id, leader_name="Hukum Singh Panwar",
                          leader_phone=phones.new("9"), discount_pct=8),
              FarmerGroup(name="Hatod FPO", village_id=villages[2].id, leader_name="Kamla Mukati",
                          leader_phone=phones.new("9"), discount_pct=5)]
    db.add_all(groups)
    await db.flush()

    # ---------- people ----------
    counts: dict[str, int] = {}

    def user(name, role, lang, rate=0, village=None):
        phone = DEMO_PHONES[role].pop(0)
        phones.used.add(phone)
        counts[role] = counts.get(role, 0) + 1
        email = f"owner@{DEMO_EMAIL_DOMAIN}" if role == "owner" else f"{role}{counts[role]}@{DEMO_EMAIL_DOMAIN}"
        if counts[role] == 1:
            lang = "en"  # the first login of every role opens in English; the others show the Hindi default
        return User(name=name, phone=phone, email=email, role=role, preferred_language=lang, password_hash=pw,
                    hourly_pay_rate=rate, home_village_id=village.id if village else None)
    owner = user("Rajesh Patidar", "owner", "en")
    staff = [user("Pooja Sharma", "staff", "en"), user("Imran Khan", "staff", "en")]
    ops = [user(n, "operator", "hi", 150 + 10 * (i % 3), villages[i % len(villages)]) for i, n in enumerate(
        ["Rakesh Yadav", "Sonu Jat", "Babulal Malviya", "Deepak Solanki", "Pappu Chouhan", "Vikram Dangi",
         "Sanjay Thakur", "Manoj Rathore", "Gurpreet Singh", "Harish Panwar"])]
    mechs = [user("Salim Mistry", "mechanic", "hi"), user("Ganesh Vishwakarma", "mechanic", "hi")]
    db.add_all([owner, *staff, *ops, *mechs])

    # ---------- fleet ----------
    models = ["Mahindra 575 DI", "Swaraj 744 FE", "Sonalika DI 745", "John Deere 5050D", "Mahindra 475 DI",
              "Eicher 380", "Massey Ferguson 241", "Swaraj 855 FE"]
    tractors = [Machine(code=f"T-{i + 1:02d}", name=f"Tractor {i + 1} ({models[i].split()[0]})", type="tractor", model=models[i],
                        registration_no=f"MP09 AB {4100 + i}", engine_hours=D(1200 + 310 * i),
                        service_interval_hours=250, last_service_engine_hours=D(1200 + 310 * i - (60 + 25 * i)),
                        last_service_date=T - timedelta(days=40 + 6 * i), purchase_cost=D(650000 + 40000 * (i % 3)),
                        purchase_date=date(2019 + i % 5, 4, 1)) for i in range(8)]
    tractors[6].last_service_engine_hours = tractors[6].engine_hours - 232  # due soon
    drills = [Machine(code=f"SD-{i + 1:02d}", name=f"Seed Drill {i + 1}", type="seed_drill", model="Dasmesh 9-tyne",
                      engine_hours=0, service_interval_hours=250) for i in range(5)]
    h1 = Machine(code="H-01", name="Harvester 1 (Kartar 4000)", type="harvester", model="Kartar 4000", registration_no="MP09 HC 2211",
                 engine_hours=D(2480), service_interval_hours=200, last_service_engine_hours=D(2200),
                 last_service_date=T - timedelta(days=120), purchase_cost=D(2200000), purchase_date=date(2018, 2, 10),
                 notes="Last service was due 80 engine hours ago")
    h2 = Machine(code="H-02", name="Harvester 2 (Preet 987)", type="harvester", model="Preet 987", registration_no="MP09 HC 7310",
                 engine_hours=D(140), service_interval_hours=200, last_service_engine_hours=D(0), purchase_cost=D(2500000),
                 purchase_date=date(y, 9, 20), notes="New harvester – 40% subsidy claimed")
    reapers = [Machine(code=f"SR-{i + 1:02d}", name=f"Straw Reaper {i + 1}", type="straw_reaper", model="Dasmesh 517",
                       engine_hours=0, service_interval_hours=250) for i in range(2)]
    db.add_all([*tractors, *drills, h1, h2, *reapers])
    tools = ([Tool(code=f"BS-{i + 1:02d}", type="battery_sprayer", name="Battery sprayer 16 L") for i in range(12)]
             + [Tool(code=f"WP-{i + 1:02d}", type="water_pump", name="Water pump 5 HP") for i in range(5)])
    db.add_all(tools)
    parts = [SparePart(name=n, part_no=p, machine_type=mt, qty=q, min_qty=mn, unit_cost=c) for n, p, mt, q, mn, c in [
        ("Engine oil 15W-40 (5 L)", "OIL-1540-5", "tractor", 14, 6, 1650), ("Oil filter", "OF-575", "tractor", 7, 4, 380),
        ("Diesel filter", "DF-575", "tractor", 3, 4, 420), ("Air filter", "AF-575", "tractor", 5, 3, 690),
        ("Rotavator blade (L)", "RB-L-42", "tractor", 36, 24, 210), ("Hydraulic oil (10 L)", "HYD-10", "tractor", 4, 2, 2100),
        ("Harvester main drive belt", "HB-K4000-MD", "harvester", 0, 2, 6800),
        ("Harvester cutter knife section", "HK-SEC", "harvester", 40, 30, 55), ("Concave rubber bar", "HC-RB", "harvester", 2, 4, 950),
        ("Seed drill tyne", "SD-TYNE", "seed_drill", 9, 6, 480), ("Straw reaper blade", "SR-BLD", "straw_reaper", 12, 8, 320),
    ]]
    db.add_all(parts)
    await db.flush()
    # two operators have gone home to sow their own fields
    for o in ops[8:10]:
        db.add(OperatorUnavailability(operator_id=o.id, from_ts=at(T, 0), to_ts=at(T + timedelta(days=3), 0),
                                      reason="Gone home to sow own field"))

    # ---------- farmers & fields ----------
    farmers: list[Farmer] = []
    fields: dict[int, list[Field]] = {}
    for i in range(80):
        v = villages[i % len(villages)]
        g = next((gr for gr in groups if gr.village_id == v.id), None) if i % 3 == 0 else None
        f = Farmer(name=f"{R.choice(FIRST)} {R.choice(LAST)}", phone=None if i in (17, 53) else phones.new(R.choice("6789")),
                   village_id=v.id, group_id=g.id if g else None, preferred_language="en" if i % 11 == 0 else "hi",
                   status_token=secrets.token_urlsafe(16))
        farmers.append(f)
    db.add_all(farmers)
    await db.flush()
    for i, f in enumerate(farmers):
        v = villages[i % len(villages)]
        fl = []
        for k in range(1 if i % 4 else 2):
            if R.random() < 0.6:
                bigha = D(R.choice([4, 6, 8, 10, 12, 15, 20]))
                fl.append(Field(farmer_id=f.id, village_id=v.id, name=["Ghar wala khet", "Nadi wala khet", "Sadak wala khet"][k],
                                area_acres=(bigha * v.bigha_to_acre).quantize(D("0.001")), original_value=bigha,
                                original_unit="bigha", survey_no=f"{R.randint(10, 480)}/{R.randint(1, 9)}"))
            else:
                ac = D(R.choice(["1.5", "2", "2.5", "3", "4", "5", "6"]))
                fl.append(Field(farmer_id=f.id, village_id=v.id, name=["Main field", "Back field", "Canal field"][k],
                                area_acres=ac, original_value=ac, original_unit="acre"))
        fields[f.id] = fl
        db.add_all(fl)
    await db.flush()

    # ---------- past work (confirmed jobs) ----------
    meter = {m.id: D(m.engine_hours) - D(60) for m in [*tractors, h1, h2]}  # history ends at today's engine hours
    meter[h1.id] = D(h1.engine_hours) - D(70)
    jobs_made: list[tuple[JobLog, Booking]] = []
    groups_by_id = {g.id: g for g in groups}

    def add_job(day: date, slot: int, f: Farmer, fld: Field, code: str, machine: Machine, op: User, implement: Machine | None,
                crop: str, status: str = "confirmed", stuck: int = 0):
        s = svc[code]
        start = at(day, 7 if slot == 0 else 13)
        acres = D(fld.area_acres)
        hours = min(D(6), max(D("0.5"), (acres / (s.acres_per_hour or 1)).quantize(D("0.1"))))
        end = start + timedelta(minutes=int(hours * 60) + 15)
        disc = D(groups_by_id[f.group_id].discount_pct) if f.group_id else D(0)
        b = Booking(farmer_id=f.id, field_id=fld.id, service_id=s.id, machine_id=machine.id,
                    implement_id=implement.id if implement else None, operator_id=op.id, crop=crop, scheduled_start=start,
                    scheduled_end=end, blocked_from=start - timedelta(minutes=20), blocked_to=end, travel_minutes=20,
                    travel_from_village_id=depot.id, est_acres=acres, rate=s.rate, discount_pct=disc,
                    status="completed" if status == "confirmed" else "in_progress", created_by=staff[0].id)
        ms = meter[machine.id]
        run = hours + D(stuck) / 60 + D(R.choice(["0", "0.1", "0.2"]))
        me = ms + run.quantize(D("0.1"))
        meter[machine.id] = me + D("0.3")
        covered = (acres * D(R.choice(["0.92", "0.97", "1", "1", "1"]))).quantize(D("0.001"))
        qty = (me - ms - D(stuck) / 60).quantize(D("0.001")) if s.unit == "hour" else covered
        amount = money(qty * s.rate * (100 - disc) / 100)
        j = JobLog(operator_id=op.id, machine_id=machine.id, status=status, started_at=start + timedelta(minutes=5), meter_start=ms,
                   ended_at=start + timedelta(minutes=int(run * 60) + 5), meter_end=me, acres_covered=covered,
                   stuck_minutes=stuck, stuck_reason="Stuck in wet black soil" if stuck else None,
                   photo_url=None, acre_mismatch=False, billable_qty=qty, amount=amount,
                   confirmed_at=start + timedelta(minutes=int(run * 60) + 12) if status == "confirmed" else None,
                   confirmed_via=("farmer_otp" if f.phone else "staff") if status == "confirmed" else None,
                   staff_confirm_reason=None if f.phone else ("Farmer has no phone; confirmed in person" if status == "confirmed" else None),
                   confirmed_by=op.id if status == "confirmed" else None)
        jobs_made.append((j, b))
        return b, j

    tractor_ops, harvest_ops = ops[:8], ops[8:10]
    fi = 0

    def next_farmer():
        nonlocal fi
        f = farmers[fi % len(farmers)]
        fi += 1
        return f, R.choice(fields[f.id])

    # soybean harvest (late Oct) + straw reaper follow-ups, then rabi land prep and wheat sowing
    harvest_days = [T - timedelta(days=d) for d in range(55, 43, -1)]
    for day in harvest_days:
        for k, (hv, op) in enumerate(((h1, harvest_ops[0]), (h2, harvest_ops[1]))):
            for slot in (0, 1):
                f, fld = next_farmer()
                add_job(day, slot, f, fld, "harvester", hv, op, None, "soybean")
                if R.random() < 0.6:
                    add_job(day + timedelta(days=1), slot, f, fld, "straw_reaper", tractors[6 + k], tractor_ops[6 + k],
                            reapers[k], "soybean")
    for d in range(40, 0, -1):
        day = T - timedelta(days=d)
        if day.weekday() == 6 or R.random() < 0.15:
            continue
        for k in range(R.randint(3, 6)):
            f, fld = next_farmer()
            code = "rotavator" if d > 18 or k % 2 else "seed_drill"
            stuck = 60 if (d == 12 and k == 0) else (R.choice([0, 0, 0, 20]) if code == "rotavator" else 0)
            add_job(day, k % 2, f, fld, code, tractors[k], tractor_ops[k], drills[k % 5] if code == "seed_drill" else None,
                    "wheat", stuck=stuck)
    # yesterday afternoon: a job waiting for the farmer's OTP
    f, fld = next_farmer()
    waiting_b, waiting_j = add_job(T - timedelta(days=1), 1, f, fld, "seed_drill", tractors[7], tractor_ops[7], drills[2], "wheat",
                                   status="ended")
    waiting_j.confirmed_by = None
    waiting_b.status = "in_progress"
    for _j, b in jobs_made:
        db.add(b)
    await db.flush()
    for j, b in jobs_made:
        j.booking_id = b.id
        db.add(j)
    for m in [*tractors, h1, h2]:
        m.engine_hours = max(D(m.engine_hours), meter[m.id])
    for i, m in enumerate(tractors):
        m.last_service_engine_hours = m.engine_hours - (232 if i == 6 else 60 + 20 * i)
    h1.last_service_engine_hours = h1.engine_hours - h1.service_interval_hours - 80
    await db.flush()

    # ---------- diesel (one suspicious fill on T-02) ----------
    for m in [*tractors, h1, h2]:
        reading = D(m.engine_hours) - 70
        for n in range(6):
            delta = D(R.choice(["9.5", "11", "12.5", "10"]))
            reading += delta
            lph = D("3.4") if m.type == "tractor" else D("9")
            litres = (delta * lph * D(R.choice(["0.95", "1", "1.05"]))).quantize(D("0.1"))
            if m is tractors[1] and n == 4:
                litres = (litres * D("1.9")).quantize(D("0.1"))
            db.add(DieselLog(machine_id=m.id, litres=litres, amount=money(litres * D("92.5")), meter_reading=min(reading, m.engine_hours),
                             entered_by=tractor_ops[0].id if m.type == "tractor" else harvest_ops[0].id,
                             filled_at=at(T - timedelta(days=30 - 5 * n), 6, 15)))

    # ---------- small tools ----------
    tool_svc = svc["small_tools"]
    checkouts = []
    for n, (tool, days_ago, planned, back_after, damage) in enumerate([
            (tools[0], 20, 2, 2, 0), (tools[1], 19, 3, 3, 0), (tools[2], 18, 2, 5, 650), (tools[12], 16, 4, 4, 0),
            (tools[3], 12, 2, 2, 0), (tools[4], 9, 3, None, 0), (tools[13], 9, 2, None, 0), (tools[5], 1, 2, None, 0),
            (tools[6], 1, 3, None, 0)]):
        f, _ = next_farmer()
        out = at(T - timedelta(days=days_ago), 8, 30)
        due = out.date() + timedelta(days=planned)
        co = ToolCheckout(tool_id=tool.id, farmer_id=f.id, service_id=tool_svc.id, checked_out_at=out, planned_days=planned,
                          due_date=due, rate_per_day=tool_svc.rate, late_fee_per_day=tool_svc.late_fee_per_day,
                          deposit=tool_svc.deposit, out_condition="Working, tank and nozzle fine" if tool.type == "battery_sprayer"
                          else "Working, pipe and foot valve fine", out_by=staff[n % 2].id)
        if back_after is not None:
            ret = out + timedelta(days=back_after, hours=2)
            st = settle_tool(planned, due, ret.date(), tool_svc.rate, tool_svc.late_fee_per_day, tool_svc.deposit, D(damage))
            co.returned_at, co.in_by = ret, staff[0].id
            co.in_condition = "Cracked tank" if damage else "Returned in good condition"
            co.damage_charge, co.late_days, co.rent_amount, co.late_amount = D(damage), st.late_days, st.rent, st.late_amount
            co.deposit_deducted, co.deposit_refund, co.excess_damage = st.deposit_deducted, st.deposit_refund, st.excess_damage
            if damage:
                tool.status, tool.condition_note = "damaged", "Cracked tank – needs replacement"
        else:
            tool.status = "checked_out"
        checkouts.append(co)
    db.add_all(checkouts)
    await db.flush()

    # ---------- bills, payments, promises ----------
    cutoff = at(T - timedelta(days=3), 0)
    to_bill = sorted({b.farmer_id for j, b in jobs_made if j.status == "confirmed" and j.confirmed_at < cutoff}
                     | {c.farmer_id for c in checkouts if c.returned_at and c.returned_at < cutoff})
    for n, fid in enumerate(to_bill):
        last_job = max((j.confirmed_at for j, b in jobs_made if b.farmer_id == fid and j.confirmed_at and j.confirmed_at < cutoff),
                       default=at(T - timedelta(days=10), 9))
        job_ids = [j.id for j, b in jobs_made if b.farmer_id == fid and j.status == "confirmed" and j.confirmed_at < cutoff]
        co_ids = [c.id for c in checkouts if c.farmer_id == fid and c.returned_at and c.returned_at < cutoff]
        inv = await create_invoice(db, fid, staff[n % 2], job_ids, co_ids)
        issued = last_job.astimezone(IST).date() + timedelta(days=1)
        inv.issue_date = issued
        roll = n % 10
        if roll < 5:  # paid in full, cash in the field or UPI
            p = await add_payment(db, inv, inv.total, "cash" if roll % 2 else "upi", None if roll % 2 else f"UPI{R.randint(10**9, 10**10)}", staff[0])
            p.paid_at = at(issued + timedelta(days=R.randint(0, 6)), 11)
        elif roll < 7:  # part paid
            p = await add_payment(db, inv, money(inv.total * D("0.4")), "cash", None, staff[1])
            p.paid_at = at(issued + timedelta(days=2), 17)
        elif roll == 7:  # will pay after the mandi sale
            db.add(PaymentPromise(farmer_id=fid, invoice_id=inv.id, promised_date=T + timedelta(days=12),
                                  note="Will pay after wheat sells at mandi", status="open", created_by=staff[0].id))
        elif roll == 8:  # promise already broken
            db.add(PaymentPromise(farmer_id=fid, invoice_id=inv.id, promised_date=T - timedelta(days=4),
                                  note="Said he would pay after soybean sale", status="broken", created_by=staff[1].id))
        if roll >= 5:
            inv.last_reminder_on = T - timedelta(days=R.randint(1, 9))
    await db.flush()

    # ---------- today's & upcoming bookings, open queue, missed calls, group booking ----------
    for k in range(5):
        f, fld = next_farmer()
        b, _ = add_job(T, k % 2, f, fld, "seed_drill" if k % 2 else "rotavator", tractors[k], tractor_ops[k],
                       drills[k] if k % 2 else None, "wheat")
        jobs_made.pop()
        b.status = "scheduled"
        db.add(b)
    for k in range(3):
        f, fld = next_farmer()
        b, _ = add_job(T + timedelta(days=1), 0, f, fld, "seed_drill", tractors[k + 2], tractor_ops[k + 2], drills[k + 2], "wheat")
        jobs_made.pop()
        b.status = "scheduled"
        db.add(b)
    for k in range(12):
        f, fld = next_farmer()
        db.add(BookingRequest(farmer_id=f.id, phone=f.phone or groups[0].leader_phone, caller_name=f.name, village_id=f.village_id,
                              field_id=fld.id, service_id=svc["seed_drill" if k % 3 else "rotavator"].id, crop="wheat",
                              preferred_date=T + timedelta(days=1 + k % 4), time_window=R.choice(["morning", "any", "afternoon"]),
                              source=R.choice(["call", "call", "voice_note", "walk_in"]), status="new",
                              received_at=at(T - timedelta(days=2), 8) + timedelta(minutes=37 * k),
                              queue_key=at(T - timedelta(days=2), 8) + timedelta(minutes=37 * k), created_by=staff[k % 2].id))
    for k in range(3):
        db.add(BookingRequest(phone=phones.new("7"), source="missed_call", status="callback_pending", time_window="any",
                              received_at=at(T, 7) + timedelta(minutes=23 * k), queue_key=at(T, 7) + timedelta(minutes=23 * k),
                              notes="Missed call – call back"))
    gb = GroupBooking(group_id=groups[0].id, service_id=svc["seed_drill"].id, preferred_date=T + timedelta(days=2),
                      discount_pct=groups[0].discount_pct, notes="Sarpanch wants seed drill for the group",
                      created_by=staff[0].id)
    db.add(gb)
    await db.flush()
    members = [f for f in farmers if f.group_id == groups[0].id][:6]
    for k, f in enumerate(members):
        fld = fields[f.id][0]
        db.add(BookingRequest(farmer_id=f.id, phone=f.phone or groups[0].leader_phone, caller_name=f.name, village_id=f.village_id,
                              field_id=fld.id, service_id=svc["seed_drill"].id, crop="wheat", preferred_date=T + timedelta(days=2),
                              time_window="any", source="group", status="new", group_booking_id=gb.id,
                              received_at=at(T - timedelta(days=1), 10, k), queue_key=at(T - timedelta(days=1), 10, k),
                              created_by=staff[0].id))

    # ---------- maintenance history ----------
    for k, m in enumerate(tractors[:6]):
        rec = MaintenanceRecord(machine_id=m.id, kind="service", description="250-hour service: engine oil, oil & diesel filters",
                                engine_hours_at=m.last_service_engine_hours, labour_cost=D(600), parts_cost=D(2450),
                                total_cost=D(3050), performed_by=mechs[k % 2].id,
                                performed_at=at(m.last_service_date or T - timedelta(days=30), 15))
        db.add(rec)
        await db.flush()
        db.add_all([MaintenancePart(record_id=rec.id, part_id=parts[0].id, qty=1, unit_cost=parts[0].unit_cost),
                    MaintenancePart(record_id=rec.id, part_id=parts[1].id, qty=1, unit_cost=parts[1].unit_cost),
                    MaintenancePart(record_id=rec.id, part_id=parts[2].id, qty=1, unit_cost=parts[2].unit_cost)])
    db.add(MaintenanceRecord(machine_id=tractors[3].id, kind="repair", description="Rotavator blades replaced (12)",
                             engine_hours_at=tractors[3].engine_hours - 30, labour_cost=D(400), parts_cost=D(2520),
                             total_cost=D(2920), performed_by=mechs[0].id, performed_at=at(T - timedelta(days=15), 16)))

    # ---------- loans, EMIs, subsidy ----------
    for lender, machine, principal, rate, months, started in [
            ("State Bank of India – Kisan tractor loan", tractors[3], D(640000), D("9.5"), 60, add_months(T.replace(day=5), -14)),
            ("Bank of Baroda – harvester term loan", h2, D(1500000), D("10.25"), 84, add_months(T.replace(day=10), -3))]:
        emi = emi_amount(principal, rate, months)
        loan = Loan(machine_id=machine.id, lender=lender, principal=principal, annual_rate_pct=rate, tenure_months=months,
                    emi_amount=emi, start_date=started)
        db.add(loan)
        await db.flush()
        for n in range(1, months + 1):
            due = add_months(started, n)
            paid = due < T.replace(day=1)
            db.add(LoanEmi(loan_id=loan.id, installment_no=n, due_date=due, amount=emi, status="paid" if paid else "due",
                           paid_at=at(due, 11) if paid else None))
    db.add(SubsidyClaim(machine_id=h2.id, scheme="SMAM – Sub-Mission on Agricultural Mechanization", machine_cost=D(2500000),
                        subsidy_pct=D(40), claim_amount=D(1000000), status="under_review", applied_on=date(y, 9, 25),
                        status_dates={"applied": date(y, 9, 25).isoformat(), "under_review": date(y, 10, 20).isoformat()},
                        document_urls=[], notes="File with district agriculture office"))

    await set_setting(db, "seeded_at", datetime.now(IST).isoformat())
    await db.commit()
    return {"villages": len(villages), "farmers": len(farmers), "machines": len(tractors) + len(drills) + 2 + len(reapers),
            "tools": len(tools), "jobs": len(jobs_made), "bills": len(to_bill), "users": 3 + len(ops) + len(mechs)}


async def main() -> int:
    ap = argparse.ArgumentParser(description="Seed TerraIQ demo data")
    ap.add_argument("--reset", action="store_true", help="wipe ALL data first, then seed")
    ap.add_argument("--wipe", action="store_true", help="wipe ALL data and stop")
    args = ap.parse_args()
    s = get_settings()
    async with SessionLocal() as db:
        if args.wipe:
            await wipe(db)
            print("All data wiped.")
            return 0
        if not s.SEED_DEMO_PASSWORD or len(s.SEED_DEMO_PASSWORD) < 8:
            print("SEED_DEMO_PASSWORD is missing in terraiq_backend/.env (8+ characters). Add it yourself, then run again.")
            return 2
        if args.reset:
            await wipe(db)
        elif await db.get(Setting, "seeded_at") is not None:
            print("Already seeded – nothing to do (use --reset to start over).")
            return 0
        elif (await db.execute(select(User.id).limit(1))).first() is not None:
            print("Database already has data – refusing to mix demo data in (use --reset to wipe and seed).")
            return 2
        out = await seed(db, s.SEED_DEMO_PASSWORD)
    print("Seeded: " + ", ".join(f"{k}={v}" for k, v in out.items()))
    print("Demo logins (phone or email, password = SEED_DEMO_PASSWORD in .env):")
    print("  owner 9000000001 / owner@terraiq.demo   staff 9000000002 / staff1@terraiq.demo")
    print("  operator 9000000011 / operator1@terraiq.demo   mechanic 9000000031 / mechanic1@terraiq.demo")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
