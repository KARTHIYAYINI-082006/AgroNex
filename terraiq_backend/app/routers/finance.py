from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import JobLog, Loan, LoanEmi, Machine, PayrollItem, PayrollRun, SubsidyClaim, User
from app.schemas import ORM
from app.security import OWNER, STAFF
from app.services import storage
from app.services.calc import IST, add_months, emi_amount, money, now_utc, today_ist
from app.services.common import audit, get_or_404

router = APIRouter(tags=["finance"])


# ---------------- payroll ----------------
class PayrollIn(BaseModel):
    period_from: date
    period_to: date

    @model_validator(mode="after")
    def _order(self):
        if self.period_to < self.period_from:
            raise ValueError("period_to before period_from")
        return self


class PayrollItemOut(ORM):
    id: int
    operator_id: int
    operator_name: str | None = None
    jobs: int
    hours: Decimal
    rate: Decimal
    amount: Decimal


class PayrollOut(ORM):
    id: int
    period_from: date
    period_to: date
    status: str
    total: Decimal
    paid_at: datetime | None
    created_at: datetime
    items: list[PayrollItemOut] = []


async def payroll_out(db: AsyncSession, run: PayrollRun) -> PayrollOut:
    rows = (await db.execute(select(PayrollItem, User.name).join(User, User.id == PayrollItem.operator_id)
                             .where(PayrollItem.run_id == run.id).order_by(User.name))).all()
    out = PayrollOut.model_validate(run)
    out.items = [PayrollItemOut.model_validate(i).model_copy(update={"operator_name": n}) for i, n in rows]
    return out


async def operator_hours(db: AsyncSession, start: date, end: date) -> list[tuple[User, int, Decimal]]:
    """Meter hours of confirmed jobs per operator, by IST start date in [start, end]."""
    lo = datetime.combine(start, datetime.min.time(), IST)
    hi = datetime.combine(end + timedelta(days=1), datetime.min.time(), IST)
    rows = (await db.execute(
        select(JobLog.operator_id, func.count(JobLog.id), func.coalesce(func.sum(JobLog.meter_end - JobLog.meter_start), 0))
        .where(JobLog.status == "confirmed", JobLog.started_at >= lo, JobLog.started_at < hi)
        .group_by(JobLog.operator_id))).all()
    out = []
    for oid, n, hrs in rows:
        u = await db.get(User, oid)
        out.append((u, int(n), Decimal(str(hrs))))
    return out


@router.get("/payroll/preview")
async def payroll_preview(period_from: date, period_to: date, _: User = Depends(OWNER),
                          db: AsyncSession = Depends(get_db)) -> list[dict]:
    return [{"operator_id": u.id, "operator_name": u.name, "jobs": n, "hours": str(h), "rate": str(u.hourly_pay_rate),
             "amount": str(money(h * u.hourly_pay_rate))} for u, n, h in await operator_hours(db, period_from, period_to)]


@router.get("/payroll", response_model=list[PayrollOut])
async def payroll_runs(_: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    runs = (await db.execute(select(PayrollRun).order_by(PayrollRun.period_from.desc()))).scalars().all()
    return [await payroll_out(db, r) for r in runs]


@router.post("/payroll", response_model=PayrollOut, status_code=201)
async def create_payroll(body: PayrollIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    clash = (await db.execute(select(PayrollRun.id).where(and_(PayrollRun.period_from <= body.period_to,
                                                               PayrollRun.period_to >= body.period_from)))).first()
    if clash:
        raise AppError("conflict", 409, details={"payroll_run_id": clash[0]})
    rows = await operator_hours(db, body.period_from, body.period_to)
    if not rows:
        raise AppError("nothing_to_bill", 422)
    run = PayrollRun(period_from=body.period_from, period_to=body.period_to, created_by=me.id, total=0)
    db.add(run)
    await db.flush()
    total = Decimal(0)
    for u, n, h in rows:
        amt = money(h * u.hourly_pay_rate)
        total += amt
        db.add(PayrollItem(run_id=run.id, operator_id=u.id, jobs=n, hours=h, rate=u.hourly_pay_rate, amount=amt))
    run.total = money(total)
    await audit(db, me.id, "payroll.create", "payroll_run", run.id, data={"total": str(run.total)})
    await db.commit()
    return await payroll_out(db, run)


@router.post("/payroll/{rid}/paid", response_model=PayrollOut)
async def payroll_paid(rid: int, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    run = await get_or_404(db, PayrollRun, rid)
    if run.status == "paid":
        raise AppError("invalid_state", 409)
    run.status, run.paid_at = "paid", now_utc()
    await audit(db, me.id, "payroll.paid", "payroll_run", run.id, data={"total": str(run.total)})
    await db.commit()
    return await payroll_out(db, run)


@router.delete("/payroll/{rid}", status_code=204)
async def payroll_delete(rid: int, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)) -> None:
    run = await get_or_404(db, PayrollRun, rid)
    if run.status == "paid":
        raise AppError("invalid_state", 409)
    await audit(db, me.id, "payroll.delete", "payroll_run", run.id)
    await db.delete(run)
    await db.commit()


# ---------------- loans ----------------
class LoanIn(BaseModel):
    machine_id: int | None = None
    lender: str = Field(min_length=2, max_length=120)
    principal: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    annual_rate_pct: Decimal = Field(ge=0, le=60)
    tenure_months: int = Field(gt=0, le=360)
    start_date: date
    notes: str | None = None


class EmiOut(ORM):
    id: int
    loan_id: int
    installment_no: int
    due_date: date
    amount: Decimal
    status: str
    paid_at: datetime | None


class LoanOut(ORM):
    id: int
    machine_id: int | None
    lender: str
    principal: Decimal
    annual_rate_pct: Decimal
    tenure_months: int
    emi_amount: Decimal
    start_date: date
    notes: str | None
    paid_count: int = 0
    outstanding: Decimal = Decimal(0)
    next_due: date | None = None
    emis: list[EmiOut] = []


async def loan_out(db: AsyncSession, loan: Loan, with_emis: bool = False) -> LoanOut:
    emis = (await db.execute(select(LoanEmi).where(LoanEmi.loan_id == loan.id).order_by(LoanEmi.installment_no))).scalars().all()
    due = [e for e in emis if e.status == "due"]
    out = LoanOut.model_validate(loan).model_copy(update={
        "paid_count": len(emis) - len(due), "outstanding": money(sum((e.amount for e in due), Decimal(0))),
        "next_due": due[0].due_date if due else None})
    if with_emis:
        out.emis = [EmiOut.model_validate(e) for e in emis]
    return out


@router.get("/loans", response_model=list[LoanOut])
async def loans(_: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    return [await loan_out(db, x) for x in (await db.execute(select(Loan).order_by(Loan.start_date))).scalars().all()]


@router.get("/loans/{lid}", response_model=LoanOut)
async def loan(lid: int, _: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    return await loan_out(db, await get_or_404(db, Loan, lid), True)


@router.post("/loans", response_model=LoanOut, status_code=201)
async def create_loan(body: LoanIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    if body.machine_id:
        await get_or_404(db, Machine, body.machine_id)
    emi = emi_amount(body.principal, body.annual_rate_pct, body.tenure_months)
    obj = Loan(**body.model_dump(), emi_amount=emi)
    db.add(obj)
    await db.flush()
    for n in range(1, body.tenure_months + 1):
        db.add(LoanEmi(loan_id=obj.id, installment_no=n, due_date=add_months(body.start_date, n), amount=emi))
    await audit(db, me.id, "loan.create", "loan", obj.id, data={"principal": str(body.principal), "emi": str(emi)})
    await db.commit()
    return await loan_out(db, obj, True)


@router.post("/emis/{eid}/pay", response_model=EmiOut)
async def pay_emi(eid: int, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    e = await get_or_404(db, LoanEmi, eid)
    if e.status == "paid":
        raise AppError("invalid_state", 409)
    e.status, e.paid_at = "paid", now_utc()
    await audit(db, me.id, "emi.paid", "loan_emi", e.id, data={"loan_id": e.loan_id, "amount": str(e.amount)})
    await db.commit()
    return e


@router.get("/emis/due")
async def emis_due(days: int = 31, _: User = Depends(OWNER), db: AsyncSession = Depends(get_db)) -> list[dict]:
    """Unpaid EMIs due within N days (overdue included)."""
    rows = (await db.execute(select(LoanEmi, Loan).join(Loan, Loan.id == LoanEmi.loan_id)
                             .where(LoanEmi.status == "due", LoanEmi.due_date <= today_ist() + timedelta(days=days))
                             .order_by(LoanEmi.due_date))).all()
    return [{**EmiOut.model_validate(e).model_dump(mode="json"), "lender": ln.lender, "machine_id": ln.machine_id,
             "overdue": e.due_date < today_ist()} for e, ln in rows]


# ---------------- subsidy ----------------
SUBSIDY_FLOW = {"applied": ("under_review", "rejected"), "under_review": ("approved", "rejected"),
                "approved": ("received",), "received": (), "rejected": ()}


class SubsidyIn(BaseModel):
    machine_id: int
    scheme: str = Field(min_length=3, max_length=200)
    machine_cost: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    subsidy_pct: Decimal = Field(default=Decimal(40), gt=0, le=100)
    applied_on: date
    notes: str | None = None


class SubsidyStatusIn(BaseModel):
    status: Literal["under_review", "approved", "received", "rejected"]
    on: date | None = None
    amount_received: Decimal | None = Field(default=None, ge=0)
    notes: str | None = None


class SubsidyOut(ORM):
    id: int
    machine_id: int
    scheme: str
    machine_cost: Decimal
    subsidy_pct: Decimal
    claim_amount: Decimal
    status: str
    applied_on: date
    status_dates: dict
    document_urls: list
    amount_received: Decimal
    notes: str | None


@router.get("/subsidies", response_model=list[SubsidyOut])
async def subsidies(_: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    return (await db.execute(select(SubsidyClaim).order_by(SubsidyClaim.applied_on.desc()))).scalars().all()


@router.post("/subsidies", response_model=SubsidyOut, status_code=201)
async def create_subsidy(body: SubsidyIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    await get_or_404(db, Machine, body.machine_id)
    obj = SubsidyClaim(**body.model_dump(), claim_amount=money(body.machine_cost * body.subsidy_pct / 100),
                       status_dates={"applied": body.applied_on.isoformat()}, document_urls=[])
    db.add(obj)
    await db.flush()
    await audit(db, me.id, "subsidy.create", "subsidy_claim", obj.id, data={"claim": str(obj.claim_amount)})
    await db.commit()
    return obj


@router.post("/subsidies/{sid}/status", response_model=SubsidyOut)
async def subsidy_status(sid: int, body: SubsidyStatusIn, me: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    obj = await get_or_404(db, SubsidyClaim, sid)
    if body.status not in SUBSIDY_FLOW[obj.status]:
        raise AppError("invalid_state", 409, details={"from": obj.status, "to": body.status})
    if body.status == "received":
        if body.amount_received is None:
            raise AppError("validation_error", 422, details={"field": "amount_received"})
        obj.amount_received = money(body.amount_received)
    obj.status_dates = {**obj.status_dates, body.status: (body.on or today_ist()).isoformat()}
    obj.status = body.status
    if body.notes:
        obj.notes = body.notes
    await audit(db, me.id, f"subsidy.{body.status}", "subsidy_claim", obj.id)
    await db.commit()
    return obj


@router.post("/subsidies/{sid}/documents", response_model=SubsidyOut)
async def subsidy_doc(sid: int, file: UploadFile = File(...), _: User = Depends(OWNER), db: AsyncSession = Depends(get_db)):
    obj = await get_or_404(db, SubsidyClaim, sid)
    url = await storage.upload_file(file, "doc", "terraiq/subsidy")
    obj.document_urls = [*obj.document_urls, {"url": url, "name": file.filename or "document"}]
    await db.commit()
    return obj


# ---------------- staff-visible summary used by dashboard ----------------
@router.get("/finance/summary")
async def finance_summary(_: User = Depends(STAFF), db: AsyncSession = Depends(get_db)) -> dict:
    t = today_ist()
    emi_month = (await db.execute(select(func.coalesce(func.sum(LoanEmi.amount), 0)).where(
        LoanEmi.status == "due", LoanEmi.due_date <= add_months(t.replace(day=1), 1) - timedelta(days=1)))).scalar_one()
    pending = (await db.execute(select(func.coalesce(func.sum(SubsidyClaim.claim_amount), 0)).where(
        SubsidyClaim.status.in_(("applied", "under_review", "approved"))))).scalar_one()
    return {"emis_due_this_month": str(money(emi_month)), "subsidy_pending": str(money(pending))}
