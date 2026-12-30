"""Harder to break in: admin codes, sign-in alerts, browsing limits and production settings."""

import os
import subprocess
import sys
from datetime import timedelta

import pytest
from test_admin import CASE, staff, wanted
from test_api import CONSENT, create_listing, headers, register
from test_reliability import me

from app import admin as grant_admin
from app import auth, browsing, mail
from app.database import SessionLocal
from app.models import AuthSession, Notification, User, utcnow

INBOX = "project@example.org"


@pytest.fixture
def sent(monkeypatch):
    messages = []
    monkeypatch.setenv("OPERATOR_EMAIL", INBOX)
    monkeypatch.setattr(mail, "_send", lambda *message: messages.append(message))
    return messages


def age_admin_code(email="admin@wsu.edu", minutes=16):
    with SessionLocal() as db:
        owner = db.query(User.id).filter_by(email=email).scalar()
        db.query(AuthSession).filter_by(user_id=owner).update({AuthSession.confirmed_at: utcnow() - timedelta(minutes=minutes)})
        db.commit()


def sign_in(client, email, remember=True):
    code = client.post("/auth/request-code", json={"email": email}).json()["debug_code"]
    response = client.post("/auth/verify", json={"email": email, "code": code, "remember": remember, **CONSENT})
    assert response.status_code == 200
    return response.json()["token"]


def test_big_admin_actions_need_a_recent_code(client):
    admin, seller = staff(client), register(client, "seller@wsu.edu")
    member, item, post = me(client, seller)["id"], create_listing(client, seller).json()["id"], wanted(client, seller)
    client.patch("/users/me", headers=headers(seller), json={"bio": "Hello"})
    age_admin_code()
    actions = [f"/admin/members/{member}/clear/bio", f"/admin/wanted/{post}/remove",
               f"/admin/listings/{item}/remove", f"/admin/users/{member}/suspend", f"/admin/users/{member}/restore"]
    for path in actions:
        assert client.post(path, headers=headers(admin), json=CASE).status_code == 428, path
    assert client.get("/admin/members", headers=headers(admin)).status_code == 200  # Looking still works.
    assert client.get(f"/listings/{item}").status_code == 200

    code = client.post("/admin/confirm-code", headers=headers(admin)).json()["debug_code"]
    assert client.post("/admin/confirm", headers=headers(admin), json={"code": "000000"}).status_code == 400
    assert client.post(actions[0], headers=headers(admin), json=CASE).status_code == 428
    assert client.post("/admin/confirm", headers=headers(admin), json={"code": code}).status_code == 200
    for path in actions:
        assert client.post(path, headers=headers(admin), json=CASE).status_code == 200, path
    # Each code works once.
    assert client.post("/admin/confirm", headers=headers(admin), json={"code": code}).status_code == 400


def test_an_admin_code_only_works_for_that_sign_in_and_purpose(client):
    first = staff(client)
    second = sign_in(client, "admin@wsu.edu")
    age_admin_code()
    code = client.post("/admin/confirm-code", headers=headers(first)).json()["debug_code"]
    assert client.post("/auth/verify", json={"email": "admin@wsu.edu", "code": code, **CONSENT}).status_code == 401
    assert client.post("/admin/confirm", headers=headers(first), json={"code": code}).status_code == 200
    student = me(client, register(client))["id"]
    assert client.post(f"/admin/users/{student}/suspend", headers=headers(second), json=CASE).status_code == 428
    sign_in_code = client.post("/auth/request-code", json={"email": "admin@wsu.edu"}).json()["debug_code"]
    assert client.post("/admin/confirm", headers=headers(second), json={"code": sign_in_code}).status_code == 400


def test_students_cannot_ask_for_admin_codes(client):
    student = register(client)
    assert client.post("/admin/confirm-code").status_code == 401
    assert client.post("/admin/confirm-code", headers=headers(student)).status_code == 403
    assert client.post("/admin/confirm", headers=headers(student), json={"code": "123456"}).status_code == 403


def session_of(email):
    with SessionLocal() as db:
        return db.query(AuthSession).join(User, User.id == AuthSession.user_id).filter(User.email == email).order_by(
            AuthSession.id.desc()).first()


def test_admins_are_signed_out_sooner(client):
    staff(client)
    sign_in(client, "admin@wsu.edu")
    hours = (session_of("admin@wsu.edu").expires_at - utcnow().replace(tzinfo=None)).total_seconds() / 3600
    assert 11 < hours <= 12
    with SessionLocal() as db:
        db.query(AuthSession).update({AuthSession.created_at: utcnow() - timedelta(days=6, hours=20)})
        db.commit()
    assert client.post("/auth/refresh").status_code == 200
    left = (session_of("admin@wsu.edu").expires_at - utcnow().replace(tzinfo=None)).total_seconds() / 3600
    assert 3 < left <= 4  # Seven days at most, even with a visit every day.


def test_becoming_an_admin_ends_older_sign_ins(client):
    token = register(client, "admin@wsu.edu")
    grant_admin.run("admin@wsu.edu")
    assert client.get("/auth/me", headers=headers(token)).status_code == 401


def test_each_admin_sign_in_alerts_the_project_inbox(client, sent):
    staff(client)
    sent.clear()
    sign_in(client, "admin@wsu.edu")
    [alert] = [message for message in sent if message[0] == INBOX]
    assert alert[1] == "Admin sign-in on ZZU Thrift"
    assert "admin@wsu.edu" not in "".join(alert)


def security_notices():
    with SessionLocal() as db:
        return db.query(Notification).filter_by(kind="security").count()


def test_a_new_device_tells_the_student_and_a_known_one_does_not(client, sent):
    register(client, "coug@wsu.edu")
    assert security_notices() == 0  # Signing up is not a surprise.
    sign_in(client, "coug@wsu.edu")
    assert security_notices() == 0

    client.cookies.clear()
    sent.clear()
    sign_in(client, "coug@wsu.edu")
    assert security_notices() == 1
    [alert] = [message for message in sent if "new device" in message[1]]
    assert alert[0] == "coug@wsu.edu" and "/settings" in alert[2]


def test_visiting_marks_a_browser_that_was_already_signed_in(client):
    register(client, "coug@wsu.edu")
    client.cookies.delete("zzu_device")
    assert client.post("/auth/refresh").status_code == 200
    sign_in(client, "coug@wsu.edu")
    assert security_notices() == 0


def test_a_mark_from_one_account_does_not_hide_another(client):
    register(client, "one@wsu.edu")
    mark = client.cookies.get("zzu_device")
    register(client, "two@wsu.edu")
    client.cookies.clear()
    client.cookies.set("zzu_device", mark, path="/auth")
    sign_in(client, "two@wsu.edu")
    assert security_notices() == 1


def test_new_device_emails_leave_room_for_codes(client, sent):
    for n in range(20):
        auth.send_new_device_email(f"coug{n}@wsu.edu")
    assert len(sent) == auth.NEW_DEVICE_EMAILS_PER_DAY < 20


def test_fast_browsing_is_slowed_per_visitor(client, monkeypatch):
    monkeypatch.setenv("CLIENT_IP_HEADER", "X-Test-IP")
    monkeypatch.setattr(browsing, "PER_NETWORK", 6)
    monkeypatch.setattr(browsing, "PER_MEMBER", 3)
    student = register(client)
    item, post = create_listing(client, student).json()["id"], wanted(client, student)
    member = me(client, student)["id"]
    browsing.reset()
    here = {"X-Test-IP": "10.0.0.1"}
    paths = ["/listings", f"/listings/{item}", "/wanted", f"/wanted/{post}", f"/users/{member}", f"/users/{member}/ratings"]
    assert [client.get(path, headers=here).status_code for path in paths] == [200] * 6
    refused = client.get("/listings", headers=here)
    assert refused.status_code == 429 and "minute" in refused.json()["detail"]
    assert client.get("/listings", headers={"X-Test-IP": "10.0.0.2"}).status_code == 200
    # A signed-in student has their own allowance, even on a busy network.
    signed_in = here | headers(student)
    assert [client.get("/listings", headers=signed_in).status_code for _ in range(4)] == [200] * 3 + [429]
    now = browsing.monotonic()
    monkeypatch.setattr(browsing, "monotonic", lambda: now + 61)
    assert client.get("/listings", headers=here).status_code == 200


def test_the_live_site_hides_the_api_guide():
    script = "from app.main import app; print(app.docs_url, app.redoc_url, app.openapi_url)"
    out = subprocess.run([sys.executable, "-c", script], env=os.environ | {"ENVIRONMENT": "production"},
                         capture_output=True, text=True, check=True, timeout=60)
    assert out.stdout.strip() == "None None None"


def test_the_live_site_insists_on_a_secure_connection(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app.site import create_site

    (tmp_path / "index.html").write_text("<p>home</p>")
    with TestClient(create_site(tmp_path)) as site:
        assert "strict-transport-security" not in site.get("/").headers
        monkeypatch.setattr(auth, "ENVIRONMENT", "production")
        for path in ("/", "/api/listings"):
            assert site.get(path).headers["strict-transport-security"] == "max-age=31536000"

