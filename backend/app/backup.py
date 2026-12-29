"""Copy the database and photos to a separate private bucket.

Run `python -m app.backup`. render.yaml runs it every day. It only ever adds files:
the bucket's own rules lock new copies and delete old ones (see docs/hosting.md).
"""

import logging
import os
import subprocess
import tempfile
from pathlib import Path

from botocore.exceptions import ClientError
from sqlalchemy.engine import make_url

from .database import DATABASE_URL, SessionLocal
from .models import JobRun, utcnow
from .storage import s3_client

logger = logging.getLogger(__name__)


def dump_database(path: Path) -> None:
    url = make_url(DATABASE_URL)
    # Through the environment, so the password never appears in the process list.
    env = os.environ | {
        "PGHOST": url.host or "",
        "PGPORT": str(url.port or 5432),
        "PGUSER": url.username or "",
        "PGPASSWORD": url.password or "",
        "PGDATABASE": url.database or "",
    }
    subprocess.run(
        ["pg_dump", "--format=custom", "--no-owner", "--no-privileges", f"--file={path}"], env=env, check=True
    )
    # An unreadable copy is worse than none, because nobody would know.
    subprocess.run(["pg_restore", "--list", str(path)], check=True, stdout=subprocess.DEVNULL)


def _names(client, bucket: str, prefix: str) -> set[str]:
    pages = client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix)
    return {item["Key"].removeprefix(prefix) for page in pages for item in page.get("Contents", [])}


def copy_photos(source, source_bucket: str, target, bucket: str, month: str) -> dict[str, int]:
    """Give each month its own full set, so old sets can expire without losing current photos."""
    prefix = f"photos/{month}/"
    copied = failed = 0
    for name in sorted(_names(source, source_bucket, "listings/") - _names(target, bucket, prefix)):
        try:
            photo = source.get_object(Bucket=source_bucket, Key=f"listings/{name}")
            target.put_object(
                Bucket=bucket, Key=prefix + name, Body=photo["Body"].read(), ContentType=photo["ContentType"]
            )
            copied += 1
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "NoSuchKey":
                continue  # Its owner deleted it after we listed it.
            failed += 1
            logger.error("Could not back up a photo (%s)", exc.response["Error"]["Code"])
    return {"photos": copied, "failed_photos": failed}


def run() -> dict[str, int]:
    detail: dict[str, int] = {}
    ok = False
    try:
        bucket = os.environ["BACKUP_S3_BUCKET"]
        if bucket == os.environ["S3_BUCKET"]:
            raise RuntimeError("Backups need their own private bucket, not the public photo bucket")
        target = s3_client(
            os.getenv("BACKUP_S3_ENDPOINT_URL") or os.getenv("S3_ENDPOINT_URL"),
            os.environ["BACKUP_ACCESS_KEY_ID"],
            os.environ["BACKUP_SECRET_ACCESS_KEY"],
        )
        now = utcnow()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "database.dump"
            dump_database(path)
            detail["database_bytes"] = path.stat().st_size
            with path.open("rb") as body:
                target.put_object(Bucket=bucket, Key=f"database/{now:%Y-%m-%dT%H%M%SZ}.dump", Body=body)
        source = s3_client(os.getenv("S3_ENDPOINT_URL"))
        detail |= copy_photos(source, os.environ["S3_BUCKET"], target, bucket, f"{now:%Y-%m}")
        ok = not detail["failed_photos"]
    finally:
        with SessionLocal() as db:
            db.add(JobRun(name="backup", ok=ok, detail=detail))
            db.commit()
    return detail


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    outcome = run()
    print(f"Backed up: {outcome}")
    if outcome["failed_photos"]:
        raise SystemExit("Some photos could not be backed up. Check the log.")
