from datetime import date, datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.errors import AppError
from app.models import Farmer, Service, Tool, ToolCheckout, User
from app.schemas import ORM, Page
from app.security import STAFF
from app.services import storage
from app.services.calc import IST, now_utc, settle_tool, today_ist
from app.services.common import audit, get_or_404, paginate

router = APIRouter(tags=["small tools"])


class CheckoutOut(ORM):
    id: int
    tool_id: int
    farmer_id: int
    checked_out_at: datetime
    planned_days: int
    due_date: date
    rate_per_day: Decimal
    late_fee_per_day: Decimal
    deposit: Decimal
    out_condition: str
    out_photo_url: str | None
    returned_at: datetime | None
    in_condition: str | None
    in_photo_url: str | None
    damage_charge: Decimal
    late_days: int
    rent_amount: Decimal
    late_amount: Decimal
    deposit_deducted: Decimal
    deposit_refund: Decimal
    excess_damage: Decimal
    invoice_id: int | None
    tool_code: str = ""
    tool_type: str = ""
    farmer_name: str = ""
    farmer_phone: str | None = None
    days_late_now: int = 0


async def outs(db: AsyncSession, rows: list[ToolCheckout]) -> list[CheckoutOut]:
    tools = {t.id: t for t in (await db.execute(select(Tool).where(Tool.id.in_({r.tool_id for r in rows} or {0})))).scalars().all()}
    farmers = {f.id: f for f in (await db.execute(select(Farmer).where(Farmer.id.in_({r.farmer_id for r in rows} or {0})))).scalars().all()}
    today = today_ist()
    res = []
    for r in rows:
        o = CheckoutOut.model_validate(r)
        o.tool_code, o.tool_type = tools[r.tool_id].code, tools[r.tool_id].type
        o.farmer_name, o.farmer_phone = farmers[r.farmer_id].name, farmers[r.farmer_id].phone
        o.days_late_now = max(0, (today - r.due_date).days) if r.returned_at is None else r.late_days
        res.append(o)
    return res


@router.get("/tool-checkouts", response_model=Page[CheckoutOut])
async def list_checkouts(state: str = "open", q: str | None = None, farmer_id: int | None = None, page: int = 1,
                         page_size: int = Query(50, le=200), _: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Live list: which tool is with which farmer, due date, overdue (days late)."""
    stmt = select(ToolCheckout).join(Farmer, Farmer.id == ToolCheckout.farmer_id).join(Tool, Tool.id == ToolCheckout.tool_id)
    if state == "open":
        stmt = stmt.where(ToolCheckout.returned_at.is_(None)).order_by(ToolCheckout.due_date)
    elif state == "overdue":
        stmt = stmt.where(ToolCheckout.returned_at.is_(None), ToolCheckout.due_date < today_ist()).order_by(ToolCheckout.due_date)
    else:
        stmt = stmt.where(ToolCheckout.returned_at.is_not(None)).order_by(ToolCheckout.returned_at.desc())
    if q:
        stmt = stmt.where(or_(Farmer.name.ilike(f"%{q}%"), Farmer.phone.ilike(f"%{q}%"), Tool.code.ilike(f"%{q}%")))
    if farmer_id:
        stmt = stmt.where(ToolCheckout.farmer_id == farmer_id)
    p = await paginate(db, stmt, page, page_size)
    p["items"] = await outs(db, list(p["items"]))
    return p


@router.post("/tool-checkouts", response_model=CheckoutOut, status_code=201)
async def checkout(tool_id: int = Form(...), farmer_id: int = Form(...), planned_days: int = Form(..., ge=1, le=60),
                   out_condition: str = Form(..., min_length=2), photo: UploadFile | None = File(None),
                   me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    tool = await get_or_404(db, Tool, tool_id)
    await get_or_404(db, Farmer, farmer_id)
    if tool.status != "available":
        raise AppError("tool_busy", 409)
    svc = (await db.execute(select(Service).where(Service.code == "small_tools"))).scalar_one()
    url = await storage.upload_file(photo, "image", "tool-condition") if photo and photo.filename else None
    now = now_utc()
    co = ToolCheckout(tool_id=tool.id, farmer_id=farmer_id, service_id=svc.id, checked_out_at=now, planned_days=planned_days,
                      due_date=now.astimezone(IST).date() + timedelta(days=planned_days), rate_per_day=svc.rate,
                      late_fee_per_day=svc.late_fee_per_day or svc.rate, deposit=svc.deposit, out_condition=out_condition,
                      out_photo_url=url, out_by=me.id)
    db.add(co)
    tool.status, tool.condition_note = "checked_out", out_condition
    try:
        await db.flush()  # partial unique index: one open checkout per tool
    except IntegrityError as e:
        raise AppError("tool_busy", 409) from e
    await db.commit()
    return (await outs(db, [co]))[0]


@router.post("/tool-checkouts/{cid}/checkin", response_model=CheckoutOut)
async def checkin(cid: int, in_condition: str = Form(..., min_length=2), damage_charge: Decimal = Form(Decimal(0), ge=0),
                  tool_status: str = Form("available"), photo: UploadFile | None = File(None),
                  me: User = Depends(STAFF), db: AsyncSession = Depends(get_db)):
    """Settlement exactly as the PDF: rent; late days charged on their own; damage taken from the deposit, rest refunded."""
    co = await get_or_404(db, ToolCheckout, cid)
    if co.returned_at is not None:
        raise AppError("invalid_state", 409)
    if tool_status not in ("available", "damaged"):
        raise AppError("validation_error", 422)
    url = await storage.upload_file(photo, "image", "tool-condition") if photo and photo.filename else None
    now = now_utc()
    s = settle_tool(co.planned_days, co.due_date, now.astimezone(IST).date(), co.rate_per_day, co.late_fee_per_day,
                    co.deposit, damage_charge)
    co.returned_at, co.in_condition, co.in_photo_url, co.in_by = now, in_condition, url, me.id
    co.damage_charge, co.late_days, co.rent_amount, co.late_amount = damage_charge, s.late_days, s.rent, s.late_amount
    co.deposit_deducted, co.deposit_refund, co.excess_damage = s.deposit_deducted, s.deposit_refund, s.excess_damage
    tool = await db.get(Tool, co.tool_id)
    tool.status, tool.condition_note = tool_status, in_condition
    if damage_charge > 0:
        await audit(db, me.id, "tool.damage_charge", "tool_checkout", co.id,
                    data={"damage": str(damage_charge), "deposit_refund": str(s.deposit_refund), "excess": str(s.excess_damage)})
    await db.commit()
    return (await outs(db, [co]))[0]
