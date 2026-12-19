from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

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

    CLOUDINARY_CLOUD_NAME: str = ""
    CLOUDINARY_API_KEY: str = ""
    CLOUDINARY_API_SECRET: str = ""

    JWT_EXPIRE_HOURS: int = 12
    ENV: str = "dev"
    DNS_FALLBACK: bool = False

    @property
    def async_database_url(self) -> str:
        return normalize_db_url(self.DATABASE_URL)

    @property
    def cors_origins(self) -> list[str]:
        origins = {self.FRONTEND_URL.rstrip("/")}
        if self.ENV == "dev":
            origins.add("http://localhost:5173")
        return sorted(origins)


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
