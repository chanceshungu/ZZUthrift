"""What the project inbox hears about, and what it must never receive."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException

from app import auth, mail, site_alerts
from app.database import SessionLocal
from app.models import JobRun, Report, ReportStatus, utcnow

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


def report(client, reporter, target, reason="scam", details=""):
    body = {"target_type": "user", "target_id": target, "reason": reason, "details": details}
    assert client.post("/reports", headers=reporter, json=body).status_code == 201


def test_waiting_reports_arrive_as_one_email_that_says_what_each_is_about(client, sent):
    _, buyer = sign_in(client)
    _, seller = sign_in(client, "alex@wsu.edu")
    target = client.get("/auth/me", headers=seller).json()["id"]
    sent.clear()
    report(client, buyer, target, "scam", "Private words")
    report(client, buyer, target, "scam")
    report(client, buyer, target, "threats")
    report(client, buyer, target, "Call me at 555-0100")  # Not one of the choices, so its words stay out.
    assert sent == []  # Nothing goes out one by one.

    site_alerts.report_digest()
    site_alerts.report_digest()
    [alert] = inbox(sent)
    assert alert[1] == "New report on ZZU Thrift"  # Gmail files it by this subject.
    for copy in alert[2:]:
        assert "4 new reports" in copy
        assert "Profile: Scam, fraud or spam (2 reports)" in copy
        assert "Profile: Threats or violence" in copy and "Profile: Something else" in copy
    for private in ("Private words", "555-0100", "sam@wsu.edu", "alex@wsu.edu", "Sam Student"):
        assert private not in "".join(alert)

    sent.clear()
    report(client, buyer, target, "harassment")
    site_alerts.report_digest()
    assert "1 new report to" in inbox(sent)[0][2] and "Scam" not in inbox(sent)[0][2]


def test_reports_past_the_daily_email_limit_wait_for_the_next_one(client, sent, monkeypatch):
    _, buyer = sign_in(client)
    _, seller = sign_in(client, "alex@wsu.edu")
    target = client.get("/auth/me", headers=seller).json()["id"]
    report(client, buyer, target)
    sent.clear()
    limit = auth.enforce_rate_limit
    monkeypatch.setattr(auth, "enforce_rate_limit", lambda *_, **__: (_ for _ in ()).throw(HTTPException(429)))
    site_alerts.report_digest()
    assert sent == []
    monkeypatch.setattr(auth, "enforce_rate_limit", limit)
    site_alerts.report_digest()
    assert len(inbox(sent)) == 1


def test_a_report_already_handled_is_not_emailed(client, sent):
    _, buyer = sign_in(client)
    _, seller = sign_in(client, "alex@wsu.edu")
    report(client, buyer, client.get("/auth/me", headers=seller).json()["id"])
    sent.clear()
    with SessionLocal() as db:
        db.query(Report).one().status = ReportStatus.resolved
        db.commit()
    site_alerts.report_digest()
    assert sent == []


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
