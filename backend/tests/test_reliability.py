"""Account rights, recovery, retries and operations."""

import json
import logging
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from pyvips import Image
from sqlalchemy.exc import IntegrityError
from test_api import CONSENT, create_listing, headers, register

from app import auth, cleanup, mail
from app.database import SessionLocal, engine
from app.models import (
    ConsentRecord,
    Conversation,
    JobRun,
    Listing,
    ListingImage,
    MediaAsset,
    Message,
    ModerationAction,
    Offer,
    ProductEvent,
    Report,
    User,
    utcnow,
)


def me(client, token):
    return client.get("/auth/me", headers=headers(token)).json()


def make_admin(email):
    with SessionLocal() as db:
        db.query(User).filter_by(email=email).one().is_admin = True
        db.commit()


def upload(client, token):
    image = Image.black(500, 400, bands=3).copy(interpretation="srgb").pngsave_buffer()
    response = client.post("/listings/upload", headers=headers(token), files={"file": ("a.png", image, "image/png")})
    assert response.status_code == 200
    return response.json()["url"]


def stored(url):
    return (Path(os.environ["UPLOAD_DIR"]) / url.rsplit("/", 1)[1]).exists()


def age_deletion(listing_id, days):
    with SessionLocal() as db:
        db.get(Listing, listing_id).deleted_at = utcnow() - timedelta(days=days)
        db.commit()


def test_consent_history_is_kept_when_terms_change(client, monkeypatch):
    current = auth.TERMS_VERSION
    register(client)
    register(client)  # Signing in again under the same terms adds nothing.
    monkeypatch.setattr(auth, "TERMS_VERSION", "next-version")
    monkeypatch.setitem(CONSENT, "terms_version", "next-version")
    register(client)
    with SessionLocal() as db:
        assert [row.version for row in db.query(ConsentRecord).order_by(ConsentRecord.id)] == [current, "next-version"]


def test_deleted_listing_can_be_restored_by_its_owner_only(client):
    owner, other = register(client), register(client, "other@wsu.edu")
    url = upload(client, owner)
    item = create_listing(client, owner, image_urls=[url]).json()["id"]
    offer = client.post("/offers", headers=headers(other), json={"listing_id": item, "amount": 9}).json()["id"]
    assert client.delete(f"/listings/{item}", headers=headers(owner)).status_code == 204
    assert client.get("/listings").json() == []
    with SessionLocal() as db:
        assert db.get(Offer, offer).status == "expired"
        first = db.get(Listing, item).deleted_at
    client.delete(f"/listings/{item}", headers=headers(owner))
    with SessionLocal() as db:
        assert db.get(Listing, item).deleted_at == first
    cleanup.run()
    assert stored(url)
    assert client.get("/listings/deleted", headers=headers(other)).json() == []
    assert client.post(f"/listings/{item}/restore", headers=headers(other)).status_code == 404
    assert [row["id"] for row in client.get("/listings/deleted", headers=headers(owner)).json()] == [item]
    restored = client.post(f"/listings/{item}/restore", headers=headers(owner))
    assert restored.status_code == 200
    assert restored.json()["status"] == "available" and restored.json()["images"]
    assert [row["id"] for row in client.get("/listings").json()] == [item]


def test_photos_are_erased_after_the_restore_period(client):
    owner = register(client)
    url = upload(client, owner)
    item = create_listing(client, owner, image_urls=[url]).json()["id"]
    client.delete(f"/listings/{item}", headers=headers(owner))
    age_deletion(item, 8)
    preview = cleanup.run(dry_run=True)
    assert preview["deleted_listing_photos"] == 1 and preview["uploads"] == 1
    assert stored(url)
    with SessionLocal() as db:
        assert db.query(ListingImage).count() == 1 and db.query(JobRun).count() == 0
    assert client.post(f"/listings/{item}/restore", headers=headers(owner)).status_code == 404
    cleanup.run()
    assert not stored(url)
    with SessionLocal() as db:
        assert db.query(MediaAsset).count() == 0


def test_owner_cannot_restore_a_moderated_listing(client):
    admin, owner = register(client, "admin@wsu.edu"), register(client)
    make_admin("admin@wsu.edu")
    item = create_listing(client, owner).json()["id"]
    client.post(f"/admin/listings/{item}/remove", headers=headers(admin), json={"reason": "Counterfeit"})
    client.delete(f"/listings/{item}", headers=headers(owner))
    assert client.get("/listings/deleted", headers=headers(owner)).json() == []
    assert client.post(f"/listings/{item}/restore", headers=headers(owner)).status_code == 404


def test_self_service_deletion_needs_a_deletion_code(client):
    token = register(client, "leaving@wsu.edu")
    url = upload(client, token)
    create_listing(client, token, image_urls=[url])
    path = "/users/me/delete"
    code = client.post("/users/me/delete-code", headers=headers(token)).json()["debug_code"]
    # A deletion code cannot sign anyone in.
    assert client.post("/auth/verify", json={"email": "leaving@wsu.edu", "code": code, **CONSENT}).status_code == 401
    assert client.post(path, headers=headers(token), json={"code": code, "confirm": "yes"}).status_code == 422
    done = client.post(path, headers=headers(token), json={"code": code, "confirm": "DELETE"})
    assert done.json() == {"deleted": True}
    assert client.get("/auth/me", headers=headers(token)).status_code == 401
    assert client.get("/listings").json() == []
    assert not stored(url)
    with SessionLocal() as db:
        user = db.query(User).one()
        assert user.anonymized_at and user.email.endswith("@example.invalid")
        assert db.query(ModerationAction).one().action == "self_delete"


def test_sign_in_code_cannot_delete_an_account(client):
    token = register(client)
    code = client.post("/auth/request-code", json={"email": "new.coug@wsu.edu"}).json()["debug_code"]
    for _ in range(auth.MAX_CODE_ATTEMPTS):
        response = client.post("/users/me/delete", headers=headers(token), json={"code": code, "confirm": "DELETE"})
        assert response.status_code == 400
    with SessionLocal() as db:
        user = db.query(User).one()
        assert user.anonymized_at is None and user.login_code_hash is None


def test_deletion_with_an_open_report_goes_to_operators(client):
    admin, seller, buyer = (register(client, f"{name}@wsu.edu") for name in ("admin", "seller", "buyer"))
    make_admin("admin@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    client.post("/reports", headers=headers(buyer), json={"target_type": "listing", "target_id": item, "reason": "scam"})

    def delete():
        code = client.post("/users/me/delete-code", headers=headers(seller)).json()["debug_code"]
        return client.post("/users/me/delete", headers=headers(seller), json={"code": code, "confirm": "DELETE"}).json()

    assert delete() == delete() == {"deleted": False}
    assert me(client, seller)["email"] == "seller@wsu.edu"
    queue = client.get("/admin/reports", headers=headers(admin)).json()
    assert sorted(row["reason"] for row in queue) == ["account deletion request", "scam"]
    for row in queue:
        client.patch(f"/admin/reports/{row['id']}", headers=headers(admin), json={"status": "resolved"})
    assert delete() == {"deleted": True}


def test_a_reported_message_holds_account_deletion(client):
    seller, buyer = register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    sent = client.post("/conversations", headers=headers(buyer), json={"listing_id": item, "body": "threat"}).json()
    client.post("/reports", headers=headers(seller), json={
        "target_type": "message", "target_id": sent["last_message"]["id"], "reason": "threat"})
    code = client.post("/users/me/delete-code", headers=headers(buyer)).json()["debug_code"]
    result = client.post("/users/me/delete", headers=headers(buyer), json={"code": code, "confirm": "DELETE"})
    assert result.json() == {"deleted": False}


def test_saved_searches_stop_at_fifty(client):
    token = register(client)
    codes = [client.post("/saved-searches", headers=headers(token), json={"name": f"Search {n}"}).status_code
             for n in range(51)]
    assert codes == [201] * 50 + [409]


def test_export_contains_only_the_requesting_account(client):
    seller, buyer = register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    convo = client.post("/conversations", headers=headers(buyer), json={"listing_id": item, "body": "buyer secret"}).json()
    client.post(f"/conversations/{convo['id']}/messages", headers=headers(seller), json={"body": "seller reply"})
    response = client.get("/users/me/export", headers=headers(seller))
    assert response.status_code == 200
    data = response.json()
    assert data["account"]["email"] == "seller@wsu.edu"
    assert [row["body"] for row in data["messages_sent"]] == ["seller reply"]
    assert [row["title"] for row in data["listings"]] == ["Modern Python textbook"]
    assert data["consents"][0]["version"] == auth.TERMS_VERSION
    for private in ("buyer secret", "buyer@wsu.edu", "token_hash", "login_code"):
        assert private not in response.text
    assert client.get("/users/me/export").status_code == 401


def test_sign_out_everywhere_ends_every_session(client):
    phone, laptop = register(client), register(client)
    bystander = register(client, "other@wsu.edu")
    assert client.post("/auth/logout-all", headers=headers(laptop)).status_code == 204
    for token in (phone, laptop):
        assert client.get("/auth/me", headers=headers(token)).status_code == 401
    assert client.get("/auth/me", headers=headers(bystander)).status_code == 200


def test_only_the_parties_can_see_who_bought_an_item(client):
    seller, buyer, rival = (register(client, f"{name}@wsu.edu") for name in ("seller", "buyer", "rival"))
    item = create_listing(client, seller).json()["id"]
    for token in (buyer, rival):
        client.post("/conversations", headers=headers(token), json={"listing_id": item, "body": "Hi"})
    buyer_id = me(client, buyer)["id"]
    client.patch(f"/listings/{item}", headers=headers(seller), json={"status": "sold", "sold_to_user_id": buyer_id})

    def seen(token=None):
        return client.get(f"/listings/{item}", headers=headers(token) if token else {}).json()["sold_to_user_id"]

    assert seen(seller) == seen(buyer) == buyer_id
    assert seen() is None and seen(rival) is None
    assert client.get("/conversations", headers=headers(rival)).json()[0]["listing"]["sold_to_user_id"] is None


def test_retried_message_is_stored_once(client):
    seller, buyer = register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    first = {"listing_id": item, "body": "Hi", "client_id": "11111111-1111-4111-8111-111111111111"}
    replies = [client.post("/conversations", headers=headers(buyer), json=first) for _ in range(2)]
    assert replies[0].json()["id"] == replies[1].json()["id"]
    path = f"/conversations/{replies[0].json()['id']}/messages"
    second = {"body": "Again", "client_id": "22222222-2222-4222-8222-222222222222"}
    sent = [client.post(path, headers=headers(buyer), json=second).json()["id"] for _ in range(2)]
    assert sent[0] == sent[1]
    with SessionLocal() as db:
        assert db.query(Message).count() == 2


def test_duplicate_and_leftover_offers(client):
    seller, buyer, rival = (register(client, f"{name}@wsu.edu") for name in ("seller", "buyer", "rival"))
    item = create_listing(client, seller).json()["id"]
    offer = {"listing_id": item, "amount": 10}
    winner = client.post("/offers", headers=headers(buyer), json=offer).json()["id"]
    assert client.post("/offers", headers=headers(buyer), json=offer).status_code == 409
    loser = client.post("/offers", headers=headers(rival), json=offer).json()["id"]
    client.post(f"/offers/{winner}/accept", headers=headers(seller))
    for token in (buyer, seller):
        assert client.post(f"/offers/{winner}/confirm", headers=headers(token)).status_code == 200
    with SessionLocal() as db:
        assert db.get(Offer, winner).status == "completed"
        assert db.get(Offer, loser).status == "expired"


def test_marking_sold_finishes_the_buyers_accepted_offer(client):
    seller, buyer, rival = (register(client, f"{name}@wsu.edu") for name in ("seller", "buyer", "rival"))
    item = create_listing(client, seller).json()["id"]
    client.post("/conversations", headers=headers(buyer), json={"listing_id": item, "body": "Hi"})
    offer = {"listing_id": item, "amount": 10}
    accepted = client.post("/offers", headers=headers(buyer), json=offer).json()["id"]
    client.post(f"/offers/{accepted}/accept", headers=headers(seller))
    later = client.post("/offers", headers=headers(buyer), json={**offer, "amount": 8}).json()["id"]
    other = client.post("/offers", headers=headers(rival), json=offer).json()["id"]
    sold = {"status": "sold", "sold_to_user_id": me(client, buyer)["id"]}
    assert client.patch(f"/listings/{item}", headers=headers(seller), json=sold).status_code == 200
    with SessionLocal() as db:
        assert [db.get(Offer, key).status for key in (accepted, later, other)] == ["completed", "expired", "expired"]
    assert client.post(f"/offers/{later}/accept", headers=headers(seller)).status_code == 400


def test_public_reviews_do_not_reveal_which_item_was_bought(client):
    seller, buyer = register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    client.post("/conversations", headers=headers(buyer), json={"listing_id": item, "body": "Hi"})
    sold = {"status": "sold", "sold_to_user_id": me(client, buyer)["id"]}
    client.patch(f"/listings/{item}", headers=headers(seller), json=sold)
    seller_id = me(client, seller)["id"]
    scores = {"stars": 5, "communication": 5, "accuracy": 5, "reliability": 5}
    path = f"/users/{seller_id}/ratings"
    assert client.post(path, headers=headers(buyer), json={"listing_id": item, **scores}).status_code == 201
    review = client.get(path).json()[0]
    assert review["stars"] == 5
    assert "listing_id" not in review and "rater_id" not in review


def test_deleted_account_leaves_no_name_in_other_peoples_notifications(client):
    seller, buyer = register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    client.patch("/users/me", headers=headers(buyer), json={"name": "Unusual Buyer"})
    item = create_listing(client, seller, title="Old lamp").json()["id"]
    other = create_listing(client, seller, title="Second desk").json()["id"]
    for listing in (item, other):
        client.post("/conversations", headers=headers(buyer), json={"listing_id": listing, "body": "Hi"})
    sold = {"status": "sold", "sold_to_user_id": me(client, buyer)["id"]}
    client.patch(f"/listings/{item}", headers=headers(seller), json=sold)
    client.post(f"/users/{me(client, seller)['id']}/ratings", headers=headers(buyer), json={
        "listing_id": item, "stars": 5, "communication": 5, "accuracy": 5, "reliability": 5})
    client.post(f"/listings/{other}/favorite", headers=headers(buyer))
    client.patch(f"/listings/{other}", headers=headers(seller), json={"price": 1})

    def notifications(token):
        return client.get("/notifications", headers=headers(token)).text

    def delete(token):
        code = client.post("/users/me/delete-code", headers=headers(token)).json()["debug_code"]
        body = {"code": code, "confirm": "DELETE"}
        assert client.post("/users/me/delete", headers=headers(token), json=body).json() == {"deleted": True}

    assert "Unusual Buyer" in notifications(seller)
    delete(buyer)
    assert "Unusual Buyer" not in notifications(seller)
    assert "5-star review" in notifications(seller)


def test_cleanup_keeps_a_returning_sign_up_with_a_live_code(client):
    body = {"email": "back@wsu.edu", "name": "Back", **CONSENT}
    client.post("/auth/request-code", json=body)
    with SessionLocal() as db:
        db.query(User).one().created_at = utcnow() - timedelta(days=8)
        db.commit()
    code = client.post("/auth/request-code", json=body).json()["debug_code"]
    cleanup.run()
    assert client.post("/auth/verify", json={"email": "back@wsu.edu", "code": code, **CONSENT}).status_code == 200


def test_cleanup_applies_retention_and_survives_storage_failure(client, monkeypatch):
    token = register(client)
    url = upload(client, token)
    client.post("/auth/request-code", json={"email": "never.confirmed@wsu.edu", "name": "Typo", **CONSENT})
    old = utcnow() - timedelta(days=91)
    with SessionLocal() as db:
        for user in db.query(User):
            user.created_at = old
            user.login_code_expires = old
        db.query(MediaAsset).one().created_at = old
        db.add_all([ProductEvent(name="visit", properties={}, created_at=old), ProductEvent(name="visit", properties={})])
        db.commit()

    def broken(self, url):
        raise OSError("storage offline")

    with monkeypatch.context() as patch:
        patch.setattr("app.storage.ImageStorage.delete", broken)
        assert cleanup.run()["failed_uploads"] == 1
    with SessionLocal() as db:
        assert [user.email for user in db.query(User)] == ["new.coug@wsu.edu"]
        assert db.query(ProductEvent).filter_by(name="visit").count() == 1
        assert db.query(MediaAsset).count() == 1
        assert db.query(JobRun).one().ok is False
    assert cleanup._due()
    assert cleanup.run()["uploads"] == 1
    assert not stored(url) and not cleanup._due()


def test_messages_and_reports_are_kept_for_a_year_unless_under_review(client):
    seller, buyer = register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")

    def chat(title, *bodies):
        item = create_listing(client, seller, title=title).json()["id"]
        for body in bodies:
            client.post("/conversations", headers=headers(buyer), json={"listing_id": item, "body": body})

    chat("Lamp", "old", "recent")
    chat("Desk", "old and alone")
    chat("Chair", "old but reported")
    old = utcnow() - timedelta(days=366)
    with SessionLocal() as db:
        ids = {row.body: row.id for row in db.query(Message)}
        for row in db.query(Message).filter(Message.body.startswith("old")):
            row.created_at = old
        for row in db.query(Conversation):
            row.created_at = old
        db.commit()
    for body in ("old but reported", "recent"):
        assert client.post("/reports", headers=headers(seller), json={
            "target_type": "message", "target_id": ids[body], "reason": body}).status_code == 201
    with SessionLocal() as db:
        for row in db.query(Report):
            row.created_at = old
            row.status = "resolved" if row.reason == "recent" else "open"
        db.commit()
    assert cleanup.run(dry_run=True)["messages"] == 2
    cleanup.run()
    with SessionLocal() as db:
        assert {row.body for row in db.query(Message)} == {"recent", "old but reported"}
        assert db.query(Conversation).count() == 2
        assert [row.reason for row in db.query(Report)] == ["old but reported"]
        db.query(Report).one().status = "resolved"
        db.commit()
    cleanup.run()
    cleanup.run()  # The report goes first. The message it protected follows in the same or next run.
    with SessionLocal() as db:
        assert {row.body for row in db.query(Message)} == {"recent"}
        assert db.query(Report).count() == 0


def test_operations_status_is_private_and_reports_missed_cleanup(client):
    admin, student = register(client, "admin@wsu.edu"), register(client)
    make_admin("admin@wsu.edu")
    assert client.get("/admin/status", headers=headers(student)).status_code == 403
    status = client.get("/admin/status", headers=headers(admin)).json()
    assert status["environment"] == "development" and status["cleanup_overdue"] is True
    cleanup.run()
    assert client.get("/admin/status", headers=headers(admin)).json()["cleanup_overdue"] is False


def test_requests_are_traced_without_personal_data(client, caplog):
    owner = register(client)
    item = create_listing(client, owner).json()["id"]
    with caplog.at_level(logging.INFO, "app.main"):
        response = client.get(f"/listings/{item}?q=private-search", headers=headers(owner))
    entry = json.loads(caplog.records[-1].message)
    assert entry["id"] == response.headers["x-request-id"]
    assert entry["route"] == "/listings/{listing_id}" and entry["status"] == 200
    assert "private-search" not in caplog.text and owner not in caplog.text


def test_failures_return_a_reference_and_conflicts_are_not_server_errors(client, monkeypatch, caplog):
    owner = register(client)
    item = create_listing(client, owner).json()["id"]

    def fail(error):
        def commit(self):
            raise error
        return commit

    with monkeypatch.context() as patch:
        patch.setattr("sqlalchemy.orm.Session.commit", fail(IntegrityError("insert", {}, Exception("duplicate"))))
        assert client.post(f"/listings/{item}/favorite", headers=headers(owner)).status_code == 409
        patch.setattr("sqlalchemy.orm.Session.commit", fail(RuntimeError("private detail")))
        response = client.post(
            f"/listings/{item}/favorite", headers={**headers(owner), "Origin": "http://localhost:5173"}
        )
    assert response.status_code == 500
    assert response.headers["x-request-id"] in response.json()["detail"]
    assert "private detail" not in response.text and "private detail" in caplog.text
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


@pytest.mark.parametrize("path", ["/listings?offset=-1", "/listings?limit=0", "/listings?limit=101"])
def test_rejects_bad_paging(client, path):
    assert client.get(path).status_code == 422


def test_rejects_large_bodies_before_parsing(client, monkeypatch):
    monkeypatch.setattr("app.main.MAX_BODY_BYTES", 100)
    assert client.post("/events", json={"name": "visit", "properties": {"x": "a" * 200}}).status_code == 413

    def chunks():
        yield b"{}"

    assert client.post("/events", content=chunks()).status_code == 411


def test_a_crowd_does_not_lock_up_the_database(client, monkeypatch):
    """Requests once held connections while waiting for threads that were waiting for connections."""
    token = register(client)
    monkeypatch.setattr(engine.pool, "_timeout", 3)
    with ThreadPoolExecutor(100) as crowd:
        results = list(crowd.map(lambda _: client.get("/auth/me", headers=headers(token)).status_code, range(300)))
    assert results == [200] * 300


def test_a_classroom_can_sign_up_from_one_network(client):
    codes = [client.post("/auth/request-code", json={"email": f"class{n}@wsu.edu"}).status_code for n in range(100)]
    assert codes == [200] * 100


@pytest.mark.parametrize(("refusal", "calls"), [("rate_limit_exceeded", 3), ("daily_quota_exceeded", 1)])
def test_busy_email_provider_is_retried_but_a_used_up_allowance_is_not(monkeypatch, caplog, refusal, calls):
    answers = [429, 429, 200]
    sent, waits = [], []

    def post(url, **_):
        sent.append(url)
        status = answers[len(sent) - 1]
        return httpx.Response(status, request=httpx.Request("POST", url), json={"name": refusal})

    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", "test")
    monkeypatch.setenv("RESEND_FROM", "codes@example.com")
    monkeypatch.setattr(mail.httpx, "post", post)
    monkeypatch.setattr(mail.time, "sleep", waits.append)
    mail.deliver("student@wsu.edu", "Code", "Hey", "123456")
    assert len(sent) == calls and len(waits) == calls - 1
    assert ("allowance is used up" in caplog.text) == (calls == 1)


def test_client_address_header_is_opt_in(client, monkeypatch):
    monkeypatch.setattr("app.routers.auth_routes.CODES_PER_NETWORK", 10)

    def attempts(address):
        return [
            client.post("/auth/request-code", json={"email": f"{address}.{n}@wsu.edu"}, headers={"CF-Connecting-IP": address}).status_code
            for n in range(11)
        ]

    monkeypatch.setenv("CLIENT_IP_HEADER", "CF-Connecting-IP")
    assert attempts("203.0.113.1")[-1] == 429
    assert attempts("203.0.113.2")[0] == 200
    monkeypatch.delenv("CLIENT_IP_HEADER")
    attempts("203.0.113.3")
    assert attempts("203.0.113.4")[0] == 429


def test_migrations_match_models_and_keep_app_logging():
    """Run in a new process, as the hosted container does at startup."""
    script = """
import logging
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from app import cleanup, mail, storage
from app.database import Base, engine
command.upgrade(Config("alembic.ini"), "head")
for name in ("app.mail", "app.storage", "app.cleanup"):
    assert not logging.getLogger(name).disabled, name
with engine.connect() as connection:
    changes = compare_metadata(MigrationContext.configure(connection), Base.metadata)
missing = [item for item in changes if isinstance(item, tuple) and item[0] in ("add_table", "add_column")]
assert not missing, missing
"""
    database = os.environ["DATABASE_URL"].replace("test.db", "migrations.db")
    result = subprocess.run(
        [sys.executable, "-c", script], env={**os.environ, "DATABASE_URL": database},
        cwd=Path(__file__).parents[1], capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 0, result.stderr
