import asyncio

import cloudinary
import cloudinary.uploader
from fastapi import UploadFile

from app.config import get_settings
from app.errors import AppError

IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}
AUDIO_TYPES = {"audio/webm", "audio/ogg", "audio/mpeg", "audio/mp3", "audio/mp4", "audio/m4a", "audio/x-m4a",
               "audio/wav", "audio/x-wav", "audio/aac", "audio/opus", "video/webm", "audio/amr"}
DOC_TYPES = IMAGE_TYPES | {"application/pdf"}
LIMITS = {"image": 8 * 1024 * 1024, "audio": 20 * 1024 * 1024, "doc": 8 * 1024 * 1024}

_configured = False


def _configure() -> None:
    global _configured
    if not _configured:
        s = get_settings()
        cloudinary.config(cloud_name=s.CLOUDINARY_CLOUD_NAME, api_key=s.CLOUDINARY_API_KEY,
                          api_secret=s.CLOUDINARY_API_SECRET, secure=True)
        _configured = True


async def read_checked(file: UploadFile, kind: str) -> bytes:
    ctype = (file.content_type or "").split(";")[0].strip().lower()
    allowed = {"image": IMAGE_TYPES, "audio": AUDIO_TYPES, "doc": DOC_TYPES}[kind]
    if ctype not in allowed:
        raise AppError("file_type", 415, details={"content_type": ctype})
    data = await file.read(LIMITS[kind] + 1)
    if len(data) > LIMITS[kind]:
        raise AppError("file_too_large", 413, details={"max_mb": LIMITS[kind] // (1024 * 1024)})
    if not data:
        raise AppError("file_type", 415)
    return data


async def upload_bytes(data: bytes, folder: str, filename: str | None = None) -> str:
    _configure()
    try:
        res = await asyncio.to_thread(
            cloudinary.uploader.upload, data, folder=f"terraiq/{folder}", resource_type="auto",
            filename_override=filename, use_filename=False, unique_filename=True,
        )
    except Exception as e:
        raise AppError("upload_failed", 502) from e
    return res["secure_url"]


async def upload_file(file: UploadFile, kind: str, folder: str) -> str:
    data = await read_checked(file, kind)
    return await upload_bytes(data, folder, file.filename)
