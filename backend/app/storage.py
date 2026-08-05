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

import os
import secrets
from pathlib import Path

_CONTENT_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}


class LocalStorage:
    def __init__(self):
        self.dir = Path(os.getenv("UPLOAD_DIR", "uploads"))
        self.dir.mkdir(exist_ok=True)

    def save(self, data: bytes, ext: str) -> str:
        name = f"{secrets.token_hex(12)}{ext}"
        (self.dir / name).write_bytes(data)
        return f"/uploads/{name}"  # relative; frontend prefixes API base

    def delete(self, url: str) -> None:
        name = Path(url).name
        target = (self.dir / name).resolve()
        if target.parent == self.dir.resolve():
            target.unlink(missing_ok=True)


class S3Storage:
    def __init__(self):
        import boto3  # optional dep, imported only when selected

        self.bucket = os.environ["S3_BUCKET"]
        self.public_base = os.environ["S3_PUBLIC_BASE_URL"].rstrip("/")
        self.client = boto3.client(
            "s3",
            region_name=os.getenv("S3_REGION") or None,
            endpoint_url=os.getenv("S3_ENDPOINT_URL") or None,
        )

    def save(self, data: bytes, ext: str) -> str:
        key = f"listings/{secrets.token_hex(12)}{ext}"
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=_CONTENT_TYPES.get(ext, "application/octet-stream"),
            CacheControl="public, max-age=31536000, immutable",
        )
        return f"{self.public_base}/{key}"  # absolute URL

    def delete(self, url: str) -> None:
        key = url.removeprefix(self.public_base + "/")
        if key.startswith("listings/"):
            self.client.delete_object(Bucket=self.bucket, Key=key)


_backend = None


def storage():
    global _backend
    if _backend is None:
        _backend = S3Storage() if os.getenv("STORAGE_BACKEND") == "s3" else LocalStorage()
    return _backend
