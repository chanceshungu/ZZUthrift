"""Each test process gets its own database and uploads, so parts of the suite can run together."""

import os
import tempfile

_scratch = tempfile.TemporaryDirectory(prefix="zzu-tests-", ignore_cleanup_errors=True)
_root = _scratch.name.replace("\\", "/")
os.environ.update(
    DATABASE_URL=f"sqlite:///{_root}/test.db",
    UPLOAD_DIR=f"{_root}/uploads",
    ENVIRONMENT="development",
    ZZU_DEBUG="true",
    EMAIL_PROVIDER="smtp",
    STORAGE_BACKEND="local",
    JWT_SECRET="test-secret-that-is-at-least-32-bytes",
)
for name in ("SMTP_HOST", "CLIENT_IP_HEADER", "AUTO_CLEANUP", "OPERATOR_EMAIL"):
    os.environ.pop(name, None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import browsing, mail  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def clean_database():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    browsing.reset()
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(autouse=True)
def send_mail_at_once(monkeypatch):
    """Skip the background thread, so tests see the result."""
    monkeypatch.setattr(mail._outbox, "submit", lambda send, *message: send(*message))


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def pytest_sessionfinish():
    engine.dispose()
