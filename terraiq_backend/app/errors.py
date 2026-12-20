"""One error format everywhere: {code, message_en, message_hi, details}."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

MESSAGES: dict[str, tuple[str, str]] = {
    "not_found": ("Not found", "नहीं मिला"),
    "unauthorized": ("Please log in again", "कृपया फिर से लॉग इन करें"),
    "forbidden": ("You are not allowed to do this", "आपको इसकी अनुमति नहीं है"),
    "bad_credentials": ("Wrong phone/email or password", "गलत फ़ोन/ईमेल या पासवर्ड"),
    "google_disabled": ("Google sign-in is not set up on the server", "सर्वर पर Google लॉग इन चालू नहीं है"),
    "google_invalid": ("Google sign-in failed. Please try again.", "Google लॉग इन नहीं हो पाया। फिर से कोशिश करें।"),
    "google_no_account": (
        "No TerraIQ account uses this Google e-mail yet. Create an account first.",
        "इस Google ईमेल से कोई TerraIQ खाता नहीं है। पहले खाता बनाएँ।",
    ),
    "wrong_role": (
        "This account is not registered for the role you picked. Choose your role and try again.",
        "यह खाता आपके चुने हुए पद का नहीं है। अपना पद चुनकर फिर से कोशिश करें।",
    ),
    "account_pending": (
        "Your account is waiting for the owner's approval.",
        "आपका खाता मालिक की मंज़ूरी का इंतज़ार कर रहा है।",
    ),
    "rate_limited": ("Too many attempts. Please wait a minute.", "बहुत अधिक प्रयास। कृपया एक मिनट रुकें।"),
    "validation_error": ("Some fields are invalid", "कुछ जानकारी सही नहीं है"),
    "duplicate": ("This record already exists", "यह रिकॉर्ड पहले से मौजूद है"),
    "conflict": ("This change conflicts with existing data", "यह बदलाव मौजूदा जानकारी से टकराता है"),
    "booking_clash": (
        "Clash: this machine, implement or operator is already booked in that time",
        "टकराव: यह मशीन, उपकरण या ऑपरेटर उस समय पहले से बुक है",
    ),
    "operator_unavailable": ("The operator is on leave at that time", "ऑपरेटर उस समय छुट्टी पर है"),
    "machine_not_available": ("This machine is not available (breakdown/maintenance)", "यह मशीन उपलब्ध नहीं है (खराबी/मरम्मत)"),
    "service_overdue": (
        "Machine service is overdue. Owner override with a reason is required.",
        "मशीन की सर्विस बाकी है। मालिक की अनुमति और कारण ज़रूरी है।",
    ),
    "wrong_machine_type": ("Machine type does not match the service", "मशीन का प्रकार सेवा से मेल नहीं खाता"),
    "queue_jump": (
        "Queue jump: an earlier request for this service is still waiting. Only the owner can override with a reason.",
        "कतार तोड़ना: इस सेवा का पहले का अनुरोध अभी बाकी है। केवल मालिक कारण सहित बदल सकते हैं।",
    ),
    "no_slot": ("No free slot found in the search window", "खोज अवधि में कोई खाली समय नहीं मिला"),
    "invalid_state": ("This action is not allowed in the current status", "वर्तमान स्थिति में यह कार्य संभव नहीं है"),
    "meter_invalid": ("End meter reading must be ≥ start reading", "अंतिम मीटर रीडिंग शुरुआती रीडिंग से कम नहीं हो सकती"),
    "otp_invalid": ("Wrong OTP", "गलत OTP"),
    "otp_expired": ("OTP expired. Please resend.", "OTP की समय सीमा समाप्त। फिर से भेजें।"),
    "otp_locked": ("Too many wrong OTP attempts. Please resend.", "बहुत सारे गलत प्रयास। OTP फिर से भेजें।"),
    "no_phone": ("Farmer has no phone number", "किसान का फ़ोन नंबर नहीं है"),
    "tool_busy": ("This tool is already checked out", "यह उपकरण पहले से किसी के पास है"),
    "insufficient_stock": ("Not enough spare parts in stock", "स्टॉक में पर्याप्त पुर्ज़े नहीं हैं"),
    "nothing_to_bill": ("No unbilled jobs or tool charges for this farmer", "इस किसान के लिए कोई बिना-बिल काम नहीं है"),
    "overpayment": ("Payment is more than the balance due", "भुगतान बकाया राशि से अधिक है"),
    "file_too_large": ("File is too large", "फ़ाइल बहुत बड़ी है"),
    "file_type": ("This file type is not allowed", "यह फ़ाइल प्रकार अनुमत नहीं है"),
    "upload_failed": ("Upload failed. Please try again.", "अपलोड विफल। फिर से प्रयास करें।"),
    "ai_failed": ("Could not read the voice note. Please fill the form manually.", "वॉइस नोट नहीं पढ़ा जा सका। कृपया फ़ॉर्म स्वयं भरें।"),
    "cron_forbidden": ("Invalid cron secret", "अमान्य क्रॉन सीक्रेट"),
    "reason_required": ("A reason is required", "कारण ज़रूरी है"),
    "server_error": ("Something went wrong", "कुछ गलत हो गया"),
}


class AppError(Exception):
    def __init__(self, code: str, status: int = 400, details: object | None = None,
                 message_en: str | None = None, message_hi: str | None = None):
        en, hi = MESSAGES.get(code, (code, code))
        self.code, self.status, self.details = code, status, details
        self.message_en, self.message_hi = message_en or en, message_hi or hi
        super().__init__(self.message_en)


def payload(code: str, en: str, hi: str, details: object | None = None) -> dict:
    return {"code": code, "message_en": en, "message_hi": hi, "details": details}


def _resp(code: str, status: int, details: object | None = None) -> JSONResponse:
    en, hi = MESSAGES.get(code, (code, code))
    return JSONResponse(payload(code, en, hi, details), status_code=status)


def is_exclusion_violation(exc: Exception) -> bool:
    orig = getattr(exc, "orig", None)
    sqlstate = getattr(orig, "sqlstate", None) or getattr(getattr(orig, "__cause__", None), "sqlstate", None)
    return sqlstate == "23P01" or "exclusion constraint" in str(exc).lower()


def install_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError):
        return JSONResponse(payload(exc.code, exc.message_en, exc.message_hi, exc.details), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        details = [{"loc": list(e.get("loc", [])), "msg": e.get("msg")} for e in exc.errors()]
        return _resp("validation_error", 422, details)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        code = {401: "unauthorized", 403: "forbidden", 404: "not_found", 429: "rate_limited"}.get(exc.status_code)
        if code:
            return _resp(code, exc.status_code)
        return JSONResponse(payload("http_error", str(exc.detail), str(exc.detail)), status_code=exc.status_code)

    @app.exception_handler(IntegrityError)
    async def _integrity(_: Request, exc: IntegrityError):
        if is_exclusion_violation(exc):
            return _resp("booking_clash", 409)
        sqlstate = getattr(getattr(exc, "orig", None), "sqlstate", None)
        if sqlstate == "23505" or "unique" in str(exc).lower():
            return _resp("duplicate", 409)
        return _resp("conflict", 409)
