"""Voice note → Groq Whisper transcript → Groq LLM strict JSON extraction (Hindi/English)."""
import json
import logging
from datetime import date

from groq import AsyncGroq
from pydantic import BaseModel, ValidationError, field_validator

from app.config import get_settings

log = logging.getLogger("terraiq.ai")


class VoiceExtraction(BaseModel):
    farmer_name: str | None = None
    phone: str | None = None
    village: str | None = None
    field_size: float | None = None
    unit: str | None = None  # acre | bigha
    crop: str | None = None  # soybean | wheat | other
    service: str | None = None  # rotavator | seed_drill | harvester | straw_reaper | small_tools
    preferred_date: date | None = None
    language: str | None = None  # hi | en
    notes: str | None = None

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        if not v:
            return None
        digits = "".join(c for c in v if c.isdigit())
        return digits[-10:] if len(digits) >= 10 else None

    @field_validator("unit")
    @classmethod
    def _unit(cls, v):
        return v if v in ("acre", "bigha") else None

    @field_validator("crop")
    @classmethod
    def _crop(cls, v):
        return v if v in ("soybean", "wheat", "other") else (None if not v else "other")

    @field_validator("service")
    @classmethod
    def _service(cls, v):
        return v if v in ("rotavator", "seed_drill", "harvester", "straw_reaper", "small_tools") else None

    @field_validator("language")
    @classmethod
    def _lang(cls, v):
        return v if v in ("hi", "en") else None

    @field_validator("field_size")
    @classmethod
    def _size(cls, v):
        return v if v is None or 0 < v < 10000 else None


SYSTEM_PROMPT = """You extract a farm-machinery booking request from a phone/WhatsApp voice-note transcript.
The speaker talks Hindi, English or Hinglish. Return ONLY a JSON object with exactly these keys:
farmer_name, phone, village, field_size, unit, crop, service, preferred_date, language, notes.
Rules:
- field_size: a number. Convert Hindi number words: एक=1, दो=2, तीन=3, चार=4, पांच=5, छह=6, सात=7, आठ=8, नौ=9,
  दस=10, ग्यारह=11, बारह=12, पंद्रह=15, बीस=20, पच्चीस=25, तीस=30, ढाई=2.5, डेढ़=1.5, साढ़े X = X+0.5.
- unit: "bigha" for बीघा/bigha, "acre" for एकड़/acre. null if unknown.
- crop: "soybean" (सोयाबीन), "wheat" (गेहूं/गेहूँ), or "other".
- service: "rotavator" (रोटावेटर, जुताई, tractor for field preparation), "seed_drill" (सीड ड्रिल, बुवाई, sowing),
  "harvester" (हार्वेस्टर, कंबाइन, कटाई), "straw_reaper" (स्ट्रॉ रीपर, भूसा, पराली), "small_tools" (स्प्रेयर, पंप).
- preferred_date: ISO YYYY-MM-DD. Today is {today}. Resolve "कल/tomorrow", "परसों", weekdays relative to today.
- phone: 10-digit Indian mobile if spoken, else null.
- village: village name in English (romanized) if possible.
- language: "hi" if the speaker mostly uses Hindi, else "en".
- notes: anything else useful, short. Use null for unknown values. Never invent data."""


async def transcribe(data: bytes, filename: str) -> tuple[str, str | None]:
    client = AsyncGroq(api_key=get_settings().GROQ_API_KEY)
    res = await client.audio.transcriptions.create(
        file=(filename or "voice.webm", data), model="whisper-large-v3", response_format="verbose_json",
    )
    text = getattr(res, "text", "") or ""
    lang = getattr(res, "language", None)
    return text.strip(), lang


async def extract(transcript: str, today: date) -> VoiceExtraction:
    s = get_settings()
    client = AsyncGroq(api_key=s.GROQ_API_KEY)
    res = await client.chat.completions.create(
        model=s.GROQ_MODEL,
        messages=[{"role": "system", "content": SYSTEM_PROMPT.replace("{today}", today.isoformat())},
                  {"role": "user", "content": transcript}],
        response_format={"type": "json_object"},
        temperature=0,
    )
    raw = res.choices[0].message.content or "{}"
    try:
        return VoiceExtraction.model_validate(json.loads(raw))
    except (json.JSONDecodeError, ValidationError) as e:
        log.warning("extraction invalid: %s", type(e).__name__)
        return VoiceExtraction()
