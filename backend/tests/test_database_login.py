"""The website's own database login, on a real PostgreSQL. CI sets TEST_POSTGRES_URL to an empty one."""

import os

import pytest
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.exc import ProgrammingError

from alembic import command
from app import database_login

URL = os.getenv("TEST_POSTGRES_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="Set TEST_POSTGRES_URL to an empty PostgreSQL database")


@pytest.fixture(scope="module")
def limited():
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("DATABASE_URL", URL)
        command.upgrade(Config("alembic.ini"), "head")
    address = database_login.prepare(URL)
    assert address and address != URL
    assert database_login.prepare(URL) == address  # A second start must not lock out the first.
    engine = create_engine(address)
    with engine.begin() as db:
        db.execute(text("INSERT INTO users (email, name, bio, created_at, is_admin, login_code_attempts) "
                        "VALUES ('coug@wsu.edu', 'Coug', '', now(), true, 0)"))
        db.execute(text("INSERT INTO moderation_actions (admin_id, action, target_id, reason, created_at) "
                        "SELECT id, 'suspend', 1, 'Test', now() FROM users"))
    yield engine
    engine.dispose()


@pytest.mark.parametrize("statement", [
    "DROP TABLE listings",
    "TRUNCATE listings",
    "ALTER TABLE users ADD COLUMN extra text",
    "CREATE TABLE extra (id int)",
    "DELETE FROM moderation_actions",
    "UPDATE moderation_actions SET reason = 'x'",
    "DELETE FROM consent_records",
    "UPDATE consent_records SET version = 'x'",
    "UPDATE alembic_version SET version_num = 'x'",
    "CREATE ROLE another LOGIN",
])
def test_the_website_cannot_wipe_tables_or_change_history(limited, statement):
    with pytest.raises(ProgrammingError, match="permission denied|must be owner"), limited.begin() as db:
        db.execute(text(statement))


def test_everyday_work_and_cleanup_still_work(limited, monkeypatch):
    from sqlalchemy.orm import sessionmaker

    from app import cleanup

    with limited.begin() as db:
        db.execute(text("SELECT id FROM users FOR UPDATE"))
        db.execute(text("UPDATE users SET bio = 'Hi'"))
        db.execute(text("INSERT INTO notifications (user_id, kind, title, body, read, created_at) "
                        "SELECT id, 'x', 'x', '', false, now() FROM users"))
        db.execute(text("DELETE FROM notifications"))
    monkeypatch.setattr(cleanup, "SessionLocal", sessionmaker(bind=limited))
    assert cleanup.run()["failed_uploads"] == 0


def test_a_host_that_forbids_new_logins_keeps_the_site_running(limited, caplog):
    # The limited login is not allowed to create logins itself.
    assert database_login.prepare(limited.url.render_as_string(hide_password=False)) is None
    assert "limited database login" in caplog.text
