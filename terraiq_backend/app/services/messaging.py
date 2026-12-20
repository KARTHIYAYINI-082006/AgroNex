"""SMS (Fast2SMS) + email (Brevo) + in-app notifications. Every message is stored in `notifications`.
Messages are queued inside the caller's transaction and dispatched after commit by `dispatch_queued`,
so a messaging failure can never break the main action."""
import logging
import re

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import SessionLocal
from app.models import Farmer, Notification, Setting, User
from app.services.calc import now_utc

log = logging.getLogger("terraiq.messaging")

# Short, simple SMS templates. Every template MUST exist in both languages (tested).
SMS_TEMPLATES: dict[str, dict[str, str]] = {
    "request_received": {
        "hi": "धरती एग्री: आपका {service} अनुरोध मिल गया। कतार में नंबर {position}। स्थिति: {link}",
        "en": "Dharti Agri: Your {service} request is received. Queue no. {position}. Status: {link}",
    },
    "booking_confirmed": {
        "hi": "धरती एग्री: {service} बुक। {date} {time} बजे। मशीन {machine}, ऑपरेटर {operator} {operator_phone}। स्थिति: {link}",
        "en": "Dharti Agri: {service} booked for {date} at {time}. Machine {machine}, operator {operator} {operator_phone}. Status: {link}",
    },
    "rescheduled": {
        "hi": "धरती एग्री: बारिश/बदलाव के कारण आपका {service} अब {date} {time} बजे है। स्थिति: {link}",
        "en": "Dharti Agri: Your {service} is moved to {date} at {time}. Status: {link}",
    },
    "delay_breakdown": {
        "hi": "धरती एग्री: मशीन खराब होने से आपका {service} ({date}) देर से होगा। माफ़ी चाहते हैं। नया समय SMS से बताएंगे। {link}",
        "en": "Dharti Agri: Your {service} on {date} is delayed due to a machine breakdown. Sorry. We will SMS the new time. {link}",
    },
    "otp": {
        "hi": "धरती एग्री: {service} काम पूरा - {qty}। ₹{amount}। सही हो तो ऑपरेटर को OTP {otp} बताएं। 10 मिनट मान्य।",
        "en": "Dharti Agri: {service} done - {qty}. Rs {amount}. If correct, tell operator OTP {otp}. Valid 10 min.",
    },
    "bill_generated": {
        "hi": "धरती एग्री: बिल {number} - कुल ₹{amount}। विवरण: {link}",
        "en": "Dharti Agri: Bill {number} - total Rs {amount}. Details: {link}",
    },
    "payment_received": {
        "hi": "धरती एग्री: ₹{amount} भुगतान मिला, धन्यवाद। बाकी ₹{balance}।",
        "en": "Dharti Agri: Payment of Rs {amount} received, thank you. Balance Rs {balance}.",
    },
    "dues_reminder": {
        "hi": "धरती एग्री: आपका ₹{amount} बकाया है। फसल बिकने पर कृपया भुगतान करें। {link}",
        "en": "Dharti Agri: Rs {amount} is due. Please pay after your crop is sold. {link}",
    },
    "tool_overdue": {
        "hi": "धरती एग्री: {tool} {days} दिन देर से है। कृपया आज लौटाएं, देरी का ₹{fee}/दिन लगेगा।",
        "en": "Dharti Agri: {tool} is {days} day(s) late. Please return today; late fee Rs {fee}/day.",
    },
    "straw_reaper": {
        "hi": "धरती एग्री: पराली न जलाएं - पकड़े जाने पर 1 साल किसान सम्मान निधि और MSP बिक्री बंद। स्ट्रॉ रीपर बुक करें: {link}",
        "en": "Dharti Agri: Don't burn stubble - you lose Kisan Samman Nidhi and MSP sales for a year. Book a straw reaper: {link}",
    },
}


async def sms_demo(db: AsyncSession, phone: str | None = None) -> bool:
    """SMS are only stored (never sent) in demo mode, and always while seeded demo data (fictitious numbers) exists.
    Numbers in SMS_TEST_NUMBERS are the exception: they always get real SMS, so OTPs can be tested on a real phone."""
    s = get_settings()
    if phone and s.FAST2SMS_API_KEY and phone[-10:] in s.sms_test_numbers:
        return False
    if s.SMS_MODE != "live":
        return True
    row = await db.get(Setting, "demo_data")
    return bool(row and row.value.get("v"))


def render_sms(template: str, lang: str, **params) -> str:
    tpl = SMS_TEMPLATES[template]
    lang = lang if lang in tpl else "hi"
    return tpl[lang].format(**params)


def status_link(token: str) -> str:
    return f"{get_settings().FRONTEND_URL.rstrip('/')}/s/{token}"


async def queue_sms(db: AsyncSession, farmer: Farmer | None, template: str, params: dict,
                    entity_type: str | None = None, entity_id: int | None = None,
                    phone: str | None = None, lang: str | None = None) -> Notification | None:
    lang = lang or (farmer.preferred_language if farmer else "hi")
    phone = phone or (farmer.phone if farmer else None)
    if not phone:
        return None
    body = render_sms(template, lang, **params)
    demo = await sms_demo(db, phone)
    n = Notification(channel="sms", recipient=phone, template=template, language=lang, body=body,
                     status="demo" if demo else "queued", farmer_id=farmer.id if farmer else None,
                     entity_type=entity_type, entity_id=entity_id, sent_at=now_utc() if demo else None)
    db.add(n)
    return n


async def queue_email(db: AsyncSession, to: str | None, subject: str, html: str, template: str,
                      user_id: int | None = None, farmer_id: int | None = None,
                      entity_type: str | None = None, entity_id: int | None = None) -> Notification | None:
    if not to:
        return None
    demo = to.lower().endswith("@terraiq.demo")  # seeded demo accounts: keep in the outbox, never send
    n = Notification(channel="email", recipient=to, template=template, language="en", subject=subject, body=html,
                     status="demo" if demo else "queued", sent_at=now_utc() if demo else None, user_id=user_id, farmer_id=farmer_id, entity_type=entity_type,
                     entity_id=entity_id)
    db.add(n)
    return n


async def notify_users(db: AsyncSession, roles: tuple[str, ...], template: str, subject: str, text_en: str,
                       text_hi: str, entity_type: str | None = None, entity_id: int | None = None,
                       sms: bool = False, email: bool = True) -> None:
    """In-app (+ optional SMS + email) alert to all active users with the given roles."""
    users = (await db.execute(select(User).where(User.role.in_(roles), User.active.is_(True)))).scalars().all()
    demo = await sms_demo(db)
    for u in users:
        body = text_hi if u.preferred_language == "hi" else text_en
        db.add(Notification(channel="in_app", recipient=str(u.id), template=template, language=u.preferred_language,
                            subject=subject, body=body, status="sent", user_id=u.id, entity_type=entity_type,
                            entity_id=entity_id, sent_at=now_utc()))
        if sms and u.phone:
            db.add(Notification(channel="sms", recipient=u.phone, template=template, language=u.preferred_language,
                                body=body[:300], status="demo" if demo else "queued", user_id=u.id,
                                entity_type=entity_type, entity_id=entity_id, sent_at=now_utc() if demo else None))
        if email and u.email:
            html = f"<p>{text_en}</p><p style='color:#555'>{text_hi}</p>"
            await queue_email(db, u.email, subject, html, template, user_id=u.id,
                              entity_type=entity_type, entity_id=entity_id)


async def _send_sms(client: httpx.AsyncClient, n: Notification) -> None:
    s = get_settings()
    if not s.FAST2SMS_API_KEY:
        raise RuntimeError("FAST2SMS_API_KEY not configured")
    number = n.recipient[-10:]
    otp = re.search(r"OTP (\d{4})", n.body) if n.template == "otp" else None
    if otp and s.FAST2SMS_OTP_ROUTE:  # Fast2SMS's own OTP text: "<code> is your verification code"
        payload = {"route": "otp", "variables_values": otp.group(1), "flash": 0, "numbers": number}
    else:
        payload = {"route": "q", "message": n.body, "language": "unicode" if n.language == "hi" else "english",
                   "flash": 0, "numbers": number}
    r = await client.post("https://www.fast2sms.com/dev/bulkV2", headers={"authorization": s.FAST2SMS_API_KEY}, json=payload)
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
    if r.status_code >= 400 or data.get("return") is False:
        # e.g. 999 "complete one transaction of 100 INR", 996 "complete website verification" (account set-up in Fast2SMS)
        raise RuntimeError(f"Fast2SMS: {str(data.get('message') or r.text)[:200]}")


async def _send_email(client: httpx.AsyncClient, n: Notification) -> None:
    s = get_settings()
    if not s.BREVO_API_KEY or not s.BREVO_SENDER_EMAIL:
        raise RuntimeError("Brevo sender not configured (BREVO_API_KEY / BREVO_SENDER_EMAIL)")
    r = await client.post(
        "https://api.brevo.com/v3/smtp/email",
        headers={"api-key": s.BREVO_API_KEY, "accept": "application/json"},
        json={"sender": {"name": s.BREVO_SENDER_NAME, "email": s.BREVO_SENDER_EMAIL},
              "to": [{"email": n.recipient}], "subject": n.subject or "TerraIQ", "htmlContent": n.body},
    )
    if r.status_code >= 400:
        raise RuntimeError(f"Brevo {r.status_code}: {r.text[:200]}")


async def dispatch_queued(limit: int = 100) -> int:
    """Send queued SMS/emails. Runs as a background task after commit and from the daily cron."""
    sent = 0
    try:
        async with SessionLocal() as db:
            rows = (await db.execute(
                select(Notification).where(Notification.status == "queued").order_by(Notification.id)
                .limit(limit).with_for_update(skip_locked=True)
            )).scalars().all()
            if not rows:
                return 0
            async with httpx.AsyncClient(timeout=10) as client:
                for n in rows:
                    try:
                        if n.channel == "sms":
                            await _send_sms(client, n)
                        elif n.channel == "email":
                            await _send_email(client, n)
                        n.status, n.sent_at, n.error = "sent", now_utc(), None
                        sent += 1
                    except Exception as e:  # never propagate
                        n.status, n.error = "failed", str(e)[:500]
                        log.warning("message %s failed: %s", n.id, type(e).__name__)
            await db.commit()
    except Exception as e:
        log.warning("dispatch failed: %s", type(e).__name__)
    return sent
