"""What the project inbox hears about, and what it must never receive."""

from datetime import UTC, datetime, timedelta

import pytest

from app import auth, mail, site_alerts
from app.database import SessionLocal
from app.models import JobRun, utcnow

CONSENT = {"terms_version": auth.TERMS_VERSION, "age_confirmed": True}
INBOX = "project@example.org"
MORNING = datetime(2026, 12, 30, 15, 5, tzinfo=UTC)


@pytest.fixture
def sent(monkeypatch):
    messages = []
    monkeypatch.setenv("OPERATOR_EMAIL", INBOX)
    monkeypatch.setattr(mail, "_send", lambda *message: messages.append(message))
    return messages


def sign_in(client, email="sam@wsu.edu"):
    code = client.post("/auth/request-code", json={"email": email, "name": "Sam Student", **CONSENT}).json()["debug_code"]
    response = client.post("/auth/verify", json={"email": email, "code": code, **CONSENT})
    assert response.status_code == 200
    return code, {"Authorization": f"Bearer {response.json()['token']}"}


def inbox(sent):
    return [message for message in sent if message[0] == INBOX]


def test_a_sign_up_alerts_once_without_saying_who_or_the_code(client, sent):
    codes = [sign_in(client)[0], sign_in(client)[0]]
    [alert] = inbox(sent)
    assert alert[1] == "New sign-up"
    for private in ("sam@wsu.edu", "Sam", *codes):
        assert private not in "".join(alert)


def test_an_unconfirmed_sign_up_does_not_alert(client, sent):
    client.post("/auth/request-code", json={"email": "sam@wsu.edu", "name": "Sam", **CONSENT})
    assert inbox(sent) == []


def test_sign_up_alerts_stop_at_ten_a_day_to_leave_emails_for_codes(sent):
    for _ in range(12):
        site_alerts.signed_up()
    assert len(sent) == 10


def test_a_report_alerts_the_inbox_without_its_details(client, sent):
    _, buyer = sign_in(client)
    _, seller = sign_in(client, "alex@wsu.edu")
    target = client.get("/auth/me", headers=seller).json()["id"]
    report = {"target_type": "user", "target_id": target, "reason": "scam", "details": "Private words"}
    assert client.post("/reports", headers=buyer, json=report).status_code == 201
    alert = inbox(sent)[-1]
    assert alert[1] == "New report on ZZU Thrift" and "A student reported a user." in alert[2]
    assert "Private words" not in "".join(alert)


def test_the_summary_counts_the_day_and_goes_out_once(client, sent, monkeypatch):
    sign_in(client)
    sign_in(client)
    sent.clear()
    with SessionLocal() as db:  # Count today's activity, whatever the clock says.
        db.add(JobRun(name="summary", ok=True, finished_at=utcnow() - timedelta(hours=1)))
        db.commit()
    monkeypatch.setattr(site_alerts, "utcnow", lambda: utcnow() + timedelta(days=2))
    site_alerts.daily_summary()
    site_alerts.daily_summary()
    [summary] = sent
    assert summary[0] == INBOX and summary[1].startswith("Daily summary for ")
    for line in ("Sign-ins: 2", "Codes requested: 2", "New sign-ups: 1", "New listings: 0", "Reports waiting: 0"):
        assert line in summary[2] and line in summary[3]
    assert "sam@wsu.edu" not in "".join(summary)


def test_the_summary_waits_for_the_morning(sent, monkeypatch):
    monkeypatch.setattr(site_alerts, "utcnow", lambda: MORNING - timedelta(minutes=10))
    with SessionLocal() as db:
        db.add(JobRun(name="summary", ok=True, finished_at=MORNING - timedelta(days=1)))
        db.commit()
    site_alerts.daily_summary()
    assert sent == []
    monkeypatch.setattr(site_alerts, "utcnow", lambda: MORNING)
    site_alerts.daily_summary()
    assert len(sent) == 1


def test_nothing_is_sent_without_a_project_inbox(client, sent, monkeypatch):
    monkeypatch.delenv("OPERATOR_EMAIL")
    sign_in(client)
    site_alerts.daily_summary()
    assert [message[0] for message in sent] == ["sam@wsu.edu"]
