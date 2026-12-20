import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.config import get_settings
from app.db import engine
from app.errors import install_handlers
from app.routers import ROUTERS

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await engine.dispose()


app = FastAPI(title="TerraIQ API", version="1.0.0", lifespan=lifespan,
              description="Dharti Agri Rentals — farm machinery rental management")
app.add_middleware(
    CORSMiddleware, allow_origins=settings.cors_origins, allow_origin_regex=settings.CORS_ORIGIN_REGEX or None,
    allow_credentials=True,
    allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Disposition"],
)
install_handlers(app)
for r in ROUTERS:
    app.include_router(r, prefix="/api/v1")


@app.get("/health", tags=["health"])
async def health() -> dict:
    try:
        async with engine.connect() as c:
            await c.execute(text("select 1"))
        db = "ok"
    except Exception:
        db = "unavailable"
    return {"status": "ok", "db": db}
