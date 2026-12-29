"""The daily copy of the database and photos."""

import io

import pytest
from botocore.exceptions import ClientError
from test_api import headers, register
from test_reliability import make_admin

from app import auth, backup
from app.database import SessionLocal, driver_url
from app.models import JobRun


class Bucket:
    def __init__(self, files=(), missing=(), broken=()):
        self.files, self.missing, self.broken = dict(files), missing, broken

    def get_paginator(self, _):
        return self

    def paginate(self, Bucket, Prefix):
        keys = [*self.files, *self.missing, *self.broken]
        # One key per page proves that every page is read.
        return [{"Contents": [{"Key": key}]} for key in keys if key.startswith(Prefix)] or [{}]

    def get_object(self, Bucket, Key):
        if Key not in self.files:
            code = "NoSuchKey" if Key in self.missing else "InternalError"
            raise ClientError({"Error": {"Code": code}}, "GetObject")
        return {"Body": io.BytesIO(self.files[Key]), "ContentType": "image/webp"}

    def put_object(self, Bucket, Key, Body, ContentType=None):
        assert Key not in self.files, "a locked copy must never be overwritten"
        self.files[Key] = Body if isinstance(Body, bytes) else Body.read()


@pytest.fixture
def buckets(monkeypatch):
    photos, copies = Bucket({"listings/a.webp": b"a", "listings/b.webp": b"b"}), Bucket()
    for name, value in {
        "S3_BUCKET": "photos", "BACKUP_S3_BUCKET": "copies",
        "BACKUP_ACCESS_KEY_ID": "backup-key", "BACKUP_SECRET_ACCESS_KEY": "backup-secret",
    }.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(backup, "s3_client", lambda endpoint, key=None, secret=None: copies if key else photos)
    monkeypatch.setattr(backup, "dump_database", lambda path: path.write_bytes(b"dump"))
    return photos, copies


def last_run():
    with SessionLocal() as db:
        return db.query(JobRun).filter_by(name="backup").order_by(JobRun.id.desc()).first()


def test_backup_copies_the_database_and_only_new_photos(client, buckets, monkeypatch):
    photos, copies = buckets
    assert backup.run() == {"database_bytes": 4, "photos": 2, "failed_photos": 0}
    assert last_run().ok
    month = f"{backup.utcnow():%Y-%m}"
    assert copies.files[f"photos/{month}/a.webp"] == b"a"
    assert [data for key, data in copies.files.items() if key.startswith("database/")] == [b"dump"]

    photos.files["listings/c.webp"] = b"c"
    assert backup.copy_photos(photos, "photos", copies, "copies", month) == {"photos": 1, "failed_photos": 0}
    # A new month starts a full set, so the old one can expire.
    assert backup.copy_photos(photos, "photos", copies, "copies", "2099-01") == {"photos": 3, "failed_photos": 0}


def test_backup_reports_failures_but_not_photos_deleted_meanwhile(client, buckets):
    photos, _ = buckets
    photos.missing = ["listings/gone.webp"]
    assert backup.run()["failed_photos"] == 0


def test_failed_backups_are_recorded(client, buckets, monkeypatch):
    photos, _ = buckets
    photos.broken = ["listings/broken.webp"]
    assert backup.run() | {"database_bytes": 4} == {"database_bytes": 4, "photos": 2, "failed_photos": 1}
    assert not last_run().ok

    monkeypatch.setattr(backup, "dump_database", lambda path: (_ for _ in ()).throw(OSError("no pg_dump")))
    before = last_run().id
    with pytest.raises(OSError):
        backup.run()
    assert last_run().id > before and not last_run().ok


def test_backup_refuses_the_public_photo_bucket(client, buckets, monkeypatch):
    monkeypatch.setenv("BACKUP_S3_BUCKET", "photos")
    with pytest.raises(RuntimeError, match="own private bucket"):
        backup.run()


def test_operations_warns_about_a_missed_backup_only_on_the_live_site(client, buckets, monkeypatch):
    from app.routers import safety

    admin = register(client, "admin@wsu.edu")
    make_admin("admin@wsu.edu")

    def overdue():
        return client.get("/admin/status", headers=headers(admin)).json()["backup_overdue"]

    assert auth.ENVIRONMENT == "development" and overdue() is False
    monkeypatch.setattr(safety, "ENVIRONMENT", "production")
    assert overdue() is True
    backup.run()
    assert overdue() is False


def test_the_address_render_provides_uses_the_installed_driver():
    assert driver_url("postgresql://u:p@db:5432/zzu") == "postgresql+psycopg://u:p@db:5432/zzu"
    assert driver_url("postgresql+psycopg://u:p@db/zzu") == "postgresql+psycopg://u:p@db/zzu"
    assert driver_url("sqlite:///./x.db") == "sqlite:///./x.db"
