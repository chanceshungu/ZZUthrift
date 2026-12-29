"""What breaks is reported, and who it happened to is not."""

import json
import logging

import pytest
import sentry_sdk
from sentry_sdk.transport import Transport
from sqlalchemy.exc import IntegrityError
from test_api import headers, register

from app import auth, errors
from app.main import app

DSN = "https://public@example.invalid/1"
EMAIL = "private.student@wsu.edu"


def explode(*_args, **_kwargs):
    """Kept apart from the values below, because reports show the lines of code around an error."""
    secret = f"code {'123' + '456'} for {EMAIL}"
    try:
        raise ValueError(secret)
    except ValueError as cause:
        raise RuntimeError(f"insert failed for {EMAIL}: {secret}") from cause


@pytest.fixture
def sent(monkeypatch):
    """Everything that would have left for Sentry, exactly as it would be sent."""
    events = []

    class Outbox(Transport):
        def capture_envelope(self, envelope):
            events.extend(item.payload.json for item in envelope.items)

    monkeypatch.setenv("SENTRY_DSN", DSN)
    monkeypatch.setattr(errors, "_today", [None, 0])
    errors.start(transport=Outbox)
    yield events
    sentry_sdk.get_client().close()
    sentry_sdk.init()


def test_nothing_starts_without_a_dsn(monkeypatch):
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    sentry_sdk.init()
    errors.start()
    assert not sentry_sdk.get_client().dsn


def test_a_server_error_is_reported_without_personal_details(client, monkeypatch, sent):
    token = register(client, EMAIL)
    monkeypatch.setattr("app.routers.users._public", explode)
    answer = client.get(f"/users/1?note={EMAIL}", headers=headers(token) | {"User-Agent": "Secret Phone"})
    assert answer.status_code == 500

    [event] = sent
    assert [item["type"] for item in event["exception"]["values"]] == ["ValueError", "RuntimeError"]
    frames = event["exception"]["values"][-1]["stacktrace"]["frames"]
    assert frames[-1]["function"] == "explode"
    assert event["tags"] == {"reference": answer.headers["X-Request-ID"], "route": "/users/{user_id}"}
    raw = json.dumps(event)
    for private in (EMAIL, "123456", token, "Secret Phone", "/users/1", "testclient"):
        assert private not in raw, private
    assert not {"request", "user", "extra", "breadcrumbs", "server_name", "contexts"} & event.keys()
    assert "vars" not in raw


def test_a_logged_error_keeps_its_wording_but_not_its_details(sent):
    logging.getLogger("app.mail").error("Resend rejected an email to %s", EMAIL)
    logging.getLogger("app.mail").warning("Not worth an email")
    [event] = sent
    assert event["logentry"] == {"message": "Resend rejected an email to %s"}
    assert EMAIL not in json.dumps(event)


def test_expected_refusals_are_not_reported(client, sent):
    assert client.get("/users/999").status_code == 404
    assert client.get("/users/me/export").status_code == 401

    @app.get("/test-conflict")
    def conflict():
        raise IntegrityError("insert", {"email": EMAIL}, Exception(EMAIL))

    try:
        assert client.get("/test-conflict").status_code == 409
    finally:
        app.router.routes.pop()
    assert sent == []


def test_a_bad_day_cannot_use_up_the_months_allowance(sent):
    for number in range(errors.DAILY_LIMIT + 20):
        try:
            raise ValueError(number)
        except ValueError:
            logging.getLogger("app").exception("Request %s failed", number)
    assert len(sent) == errors.DAILY_LIMIT
    assert errors.DAILY_LIMIT * 31 < 5000


CRASH = {
    "name": "TypeError",
    "message": "Cannot read properties of undefined (reading 'price')",
    "page": "/listing/:id",
    "places": ["ListingDetail-ab_12.js:3:456", "index-ZZ.js:1:9"],
}


def test_a_browser_crash_is_passed_on(client, sent):
    assert client.post("/crashes", json=CRASH, headers={"User-Agent": "Secret Phone"}).status_code == 202
    [event] = sent
    [crash] = event["exception"]["values"]
    assert (crash["type"], crash["value"]) == (CRASH["name"], CRASH["message"])
    # Sentry wants the line that failed last.
    assert [frame["filename"] for frame in crash["stacktrace"]["frames"]] == ["index-ZZ.js", "ListingDetail-ab_12.js"]
    assert crash["stacktrace"]["frames"][-1]["lineno"] == 3
    assert event["tags"] == {"source": "browser", "route": "/listing/:id"}
    assert "Secret Phone" not in json.dumps(event) and "testclient" not in json.dumps(event)


def test_a_browser_crash_loses_anything_personal(client, sent):
    message = f'Unexpected token in "hi, my room is 12" from {EMAIL}, call 5095551234'
    assert client.post("/crashes", json=CRASH | {"message": message}).status_code == 202
    [event] = sent
    assert event["exception"]["values"][0]["value"] == "Unexpected token in […] from […], call […]"


@pytest.mark.parametrize("change", [
    {"page": "/listing/42"}, {"page": f"/profile/{EMAIL}"}, {"page": "listing"},
    {"places": []}, {"places": ["https://evil.example/x.js:1:1"]}, {"places": ["a.js:1:1"] * 21},
    {"name": "Not a name"}, {"message": "x" * 301},
])
def test_a_made_up_crash_is_refused(client, sent, change):
    assert client.post("/crashes", json=CRASH | change).status_code == 422
    assert sent == []


def test_crash_reports_are_limited(client, sent):
    answers = [client.post("/crashes", json=CRASH).status_code for _ in range(12)]
    assert answers == [202] * 10 + [429] * 2


def test_the_server_starts_reporting_before_anything_can_fail(monkeypatch):
    from app import serve

    started = []
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setattr(errors, "start", lambda: started.append(True))

    def stop():
        raise RuntimeError("bad settings")

    monkeypatch.setattr(auth, "validate_production_config", stop)
    with pytest.raises(RuntimeError, match="bad settings"):
        serve.main()
    assert started == [True]
