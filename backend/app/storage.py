"""Image storage, behind one interface.

Default: local disk under uploads/ (served by FastAPI at /uploads).
Production: set STORAGE_BACKEND=s3 plus the env vars below and images go to
any S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, MinIO).

    STORAGE_BACKEND=s3
    S3_BUCKET=zzu-thrift-images
    S3_REGION=auto                      # "auto" for R2
    S3_ENDPOINT_URL=https://<acct>.r2.cloudflarestorage.com   # omit for AWS
    S3_PUBLIC_BASE_URL=https://images.yourdomain.com          # CDN/public base
    AWS_ACCESS_KEY_ID=...
    AWS_SECRET_ACCESS_KEY=...

boto3 is only imported when the S3 backend is selected, so the dependency is
optional for local dev (`pip install boto3` before enabling it).
"""

import logging
import os
import re
import secrets
from pathlib import Path

from pyvips import Image

from .photos import webp

logger = logging.getLogger(__name__)

_CONTENT_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}


# The canonical URL carries the actual largest width. Existing unversioned URLs
# stay valid without a schema migration or a bucket lookup on each page view.
_V1_IMAGE = re.compile(r"/[a-f0-9]{24}-v1-([1-9][0-9]{0,3})\.webp\Z")


def variant_urls(url: str) -> dict[int, str]:
    match = _V1_IMAGE.search(url)
    if not match:
        return {}
    width = int(match[1])
    stem = url.rsplit("-", 1)[0]
    sizes = [size for size in (400, 800) if size < width]
    return {size: f"{stem}-{size}.webp" for size in [*sizes, width]}


class ImageStorage:
    prefix: str

    def _put(self, name: str, data: bytes) -> None:
        raise NotImplementedError

    def _delete(self, name: str) -> None:
        raise NotImplementedError

    def save(self, data: bytes, ext: str) -> str:
        name = f"{secrets.token_hex(12)}{ext}"
        self._put(name, data)
        return f"{self.prefix}/{name}"

    def save_listing(self, image: Image) -> str:
        url = f"{self.prefix}/{secrets.token_hex(12)}-v1-{image.width}.webp"
        try:
            for width, candidate in variant_urls(url).items():
                resized = image
                if width < image.width:
                    resized = image.resize(width / image.width, kernel="lanczos3")
                self._put(candidate.rsplit("/", 1)[1], webp(resized, quality=84))
        except Exception:
            self.discard(url)
            raise
        return url

    def delete(self, url: str) -> None:
        if not url.startswith(self.prefix + "/"):
            return
        for candidate in variant_urls(url).values() or [url]:
            name = candidate.removeprefix(self.prefix + "/")
            if name and name not in {".", ".."} and "/" not in name and "\\" not in name:
                self._delete(name)

    def discard(self, url: str) -> None:
        """Best effort rollback of a partial upload. Preserve the original error."""
        try:
            self.delete(url)
        except Exception:
            logger.error("Failed to clean up incomplete image upload")


class LocalStorage(ImageStorage):
    prefix = "/uploads"

    def __init__(self):
        self.dir = Path(os.getenv("UPLOAD_DIR", "uploads"))
        self.dir.mkdir(exist_ok=True)

    def _put(self, name: str, data: bytes) -> None:
        (self.dir / name).write_bytes(data)

    def _delete(self, name: str) -> None:
        (self.dir / name).unlink(missing_ok=True)


def s3_client(endpoint: str | None, key: str | None = None, secret: str | None = None):
    """Connect with the given keys, or with AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY."""
    import boto3  # optional dep, imported only when selected
    from botocore.config import Config

    return boto3.client(
        "s3",
        region_name=os.getenv("S3_REGION") or None,
        endpoint_url=endpoint or None,
        aws_access_key_id=key,
        aws_secret_access_key=secret,
        config=Config(connect_timeout=5, read_timeout=20, retries={"mode": "standard", "total_max_attempts": 3}),
    )


class S3Storage(ImageStorage):
    def __init__(self):
        self.bucket = os.environ["S3_BUCKET"]
        self.prefix = os.environ["S3_PUBLIC_BASE_URL"].rstrip("/") + "/listings"
        self.client = s3_client(os.getenv("S3_ENDPOINT_URL"))

    def _put(self, name: str, data: bytes) -> None:
        self.client.put_object(
            Bucket=self.bucket,
            Key=f"listings/{name}",
            Body=data,
            ContentType=_CONTENT_TYPES.get(Path(name).suffix, "application/octet-stream"),
            CacheControl="public, max-age=31536000, immutable",
        )

    def _delete(self, name: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=f"listings/{name}")


_backend = None


def storage():
    global _backend
    if _backend is None:
        _backend = S3Storage() if os.getenv("STORAGE_BACKEND") == "s3" else LocalStorage()
    return _backend
