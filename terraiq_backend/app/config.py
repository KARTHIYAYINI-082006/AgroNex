from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def normalize_db_url(url: str) -> str:
    """Convert a libpq-style Neon URL into one asyncpg understands."""
    parts = urlsplit(url)
    scheme = "postgresql+asyncpg"
    query = []
    for k, v in parse_qsl(parts.query):
        if k == "channel_binding":
            continue
        if k == "sslmode":
            query.append(("ssl", v))
        else:
            query.append((k, v))
    return urlunsplit((scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    DATABASE_URL: str
    JWT_SECRET: str
    CRON_SECRET: str
    FRONTEND_URL: str = "http://localhost:5173"
    SEED_DEMO_PASSWORD: str = ""

    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"

    BREVO_API_KEY: str = ""
    BREVO_SENDER_EMAIL: str = ""
    BREVO_SENDER_NAME: str = "TerraIQ"

    FAST2SMS_API_KEY: str = ""
    SMS_MODE: str = "demo"
    # Phone numbers (comma separated) that always get REAL SMS, even in demo mode or while seeded demo data exists.
    # For testing OTPs on your own phone without texting the seeded (fictitious) numbers.
    SMS_TEST_NUMBERS: str = ""
    # Send OTPs through Fast2SMS's OTP route ("Your OTP is 1234"); needs website verification in Fast2SMS.
    # Off = the Quick SMS route ("q") with the full bilingual message; needs one Rs 100+ recharge in Fast2SMS.
    FAST2SMS_OTP_ROUTE: bool = False

    CLOUDINARY_CLOUD_NAME: str = ""
    CLOUDINARY_API_KEY: str = ""
    CLOUDINARY_API_SECRET: str = ""

    JWT_EXPIRE_HOURS: int = 12
    ENV: str = "dev"
    DNS_FALLBACK: bool = False
    DB_WS_TUNNEL: bool = False
    FIREBASE_PROJECT_ID: str = ""
    # Extra browser origins allowed to call the API, comma separated (a custom domain, a second Vercel URL).
    CORS_ORIGINS: str = ""
    # Optional regex for origins, e.g. ^https://terraiq-[a-z0-9-]+\.vercel\.app$ for Vercel preview deploys.
    CORS_ORIGIN_REGEX: str = ""

    @model_validator(mode="after")
    def _prod_safety(self):
        """Refuse to start in production with placeholder secrets or dev-only network hacks."""
        if self.ENV == "prod":
            for name in ("JWT_SECRET", "CRON_SECRET"):
                v = getattr(self, name)
                if len(v) < 32 or v.startswith("change-me"):
                    raise ValueError(f"{name} must be a random string of 32+ characters in production")
            if self.DB_WS_TUNNEL or self.DNS_FALLBACK:
                raise ValueError("DB_WS_TUNNEL and DNS_FALLBACK are for local development only; set them to 0")
            if "localhost" in self.FRONTEND_URL:
                raise ValueError("FRONTEND_URL must be the public web app URL (e.g. https://<app>.vercel.app)")
        return self

    @property
    def sms_test_numbers(self) -> set[str]:
        return {"".join(c for c in n if c.isdigit())[-10:] for n in self.SMS_TEST_NUMBERS.split(",") if n.strip()}

    @property
    def async_database_url(self) -> str:
        return normalize_db_url(self.DATABASE_URL)

    @property
    def cors_origins(self) -> list[str]:
        origins = {self.FRONTEND_URL.rstrip("/")}
        origins |= {o.strip().rstrip("/") for o in self.CORS_ORIGINS.split(",") if o.strip()}
        if self.ENV == "dev":
            origins.add("http://localhost:5173")
        return sorted(origins)


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
