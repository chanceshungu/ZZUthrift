"""People misusing the site: flooding, pretending, dodging a ban, and getting around a block."""

from datetime import timedelta

import pytest
from test_api import CONSENT, create_listing, headers, register

from app import auth
from app.database import SessionLocal
from app.models import AuthSession, ProductEvent, RateLimitCounter, User, utcnow


def ask(client, email, name="Coug", ip=""):
    body = {"email": email, **({"name": name, **CONSENT} if name else {})}
    return client.post("/auth/request-code", json=body, headers={"X-Test-IP": ip} if ip else {})


def my_id(client, token):
    return client.get("/auth/me", headers=headers(token)).json()["id"]


def test_made_up_sign_ups_cannot_use_up_the_days_emails(client, monkeypatch):
    monkeypatch.setenv("CLIENT_IP_HEADER", "X-Test-IP")
    register(client, "member@wsu.edu")
    sent = []
    monkeypatch.setattr(auth, "send_code_email", lambda email, code: sent.append(email))
    for network in range(3):
        for n in range(45):
            assert ask(client, f"made.up{network}.{n}@wsu.edu", ip=f"10.0.0.{network + 1}").status_code in {200, 503}
        assert len(sent) <= (40, 60, 60)[network]
    assert len(sent) > 50
    assert "tomorrow" in ask(client, "one.more@wsu.edu", ip="10.0.0.9").json()["detail"]
    # The same answer for a member's address, so it doesn't reveal who has an account.
    assert ask(client, "member@wsu.edu", ip="10.0.0.9").status_code == 503
    # Members still get in.
    assert ask(client, "member@wsu.edu", name=None, ip="10.0.0.9").status_code == 200
    assert sent[-1] == "member@wsu.edu"


def test_someone_else_cannot_lock_a_member_out(client, monkeypatch):
    monkeypatch.setenv("CLIENT_IP_HEADER", "X-Test-IP")
    register(client, "member@wsu.edu")
    assert [ask(client, "member@wsu.edu", None, "10.0.0.1").status_code for _ in range(5)] == [200] * 4 + [429]
    for _ in range(9):
        client.post("/auth/verify", json={"email": "member@wsu.edu", "code": "000000"}, headers={"X-Test-IP": "10.0.0.1"})
    code = ask(client, "member@wsu.edu", None, "10.0.0.2").json()["debug_code"]
    body = {"email": "member@wsu.edu", "code": code}
    assert client.post("/auth/verify", json=body, headers={"X-Test-IP": "10.0.0.2"}).status_code == 200


def test_one_home_connection_counts_as_one_visitor(client, monkeypatch):
    monkeypatch.setenv("CLIENT_IP_HEADER", "X-Test-IP")
    answers = [ask(client, "member@wsu.edu", ip=f"2001:db8:1:2::{n}").status_code for n in range(1, 6)]
    assert answers == [200] * 4 + [429]
    assert ask(client, "member@wsu.edu", ip="2001:db8:1:3::1").status_code == 200


def test_a_plus_address_is_not_a_second_person(client):
    refused = ask(client, "student+2@wsu.edu")
    assert refused.status_code == 400 and "main WSU email" in refused.json()["detail"]
    with SessionLocal() as db:
        assert not db.query(User).count()
        db.add(User(email="early+1@wsu.edu", name="Early member", email_verified_at=utcnow()))
        db.commit()
    assert ask(client, "early+1@wsu.edu", None).json()["debug_code"]  # Accounts made before this rule keep working.


@pytest.mark.parametrize("name", ["ZZU Thrift Support", "Admin", "z z u thrift", "Zzu\u200bThrift", "ＺＺＵ Team", "Official Moderator"])
def test_nobody_can_pretend_to_be_the_site(client, name):
    assert ask(client, "fake@wsu.edu", name).status_code == 422
    token = register(client, "student@wsu.edu")
    assert client.patch("/users/me", headers=headers(token), json={"name": name}).status_code == 422


def test_ordinary_names_and_profiles_are_fine(client):
    token = register(client, "student@wsu.edu")
    for name in ("Chance Shungu", "Zuzu Thrower", "Adminah Lee", "José Núñez", "李小龍"):
        assert client.patch("/users/me", headers=headers(token), json={"name": name}).json()["name"] == name
    assert client.patch("/users/me", headers=headers(token), json={"bio": "I sell vapes"}).status_code == 422


def test_banned_words_are_caught_without_blocking_harmless_items(client):
    token = register(client)
    for title in ("Hot glue gun", "Nerf guns", "Massage gun, barely used", "Alcohol markers", "Heat-gun for crafts"):
        assert create_listing(client, token, title=title).status_code == 201, title
    for title in ("Glue gun and a real gun", "V\u200bape pen", "ＧＵＮ", "Shotgun", "Adderall"):
        assert create_listing(client, token, title=title).status_code == 422, title


def test_blocking_ends_offers_between_the_two(client):
    seller, buyer, other = (register(client, f"{who}@wsu.edu") for who in ("seller", "buyer", "other"))
    item = create_listing(client, seller).json()["id"]
    mine, theirs = (
        client.post("/offers", headers=headers(who), json={"listing_id": item, "amount": 5}).json()["id"]
        for who in (buyer, other)
    )
    assert client.post(f"/users/{my_id(client, seller)}/block", headers=headers(buyer)).status_code == 201
    counter = {"amount": 7, "message": "You can't ignore me"}
    assert client.post(f"/offers/{mine}/counter", headers=headers(seller), json=counter).status_code == 403
    assert client.get("/notifications", headers=headers(buyer)).json() == []
    assert [offer["status"] for offer in client.get("/offers", headers=headers(buyer)).json()] == ["expired"]
    assert client.post(f"/offers/{theirs}/counter", headers=headers(seller), json=counter).status_code == 200


def test_signed_out_visitors_cannot_fill_the_database(client):
    big = {f"{n}{'k' * 50}": "x" * 300 for n in range(20)}
    assert client.post("/events", json={"name": "visit", "properties": big}).status_code == 202
    with SessionLocal() as db:
        assert len(str(db.query(ProductEvent).filter_by(name="visit").one().properties)) < 600
    for _ in range(3):
        client.post("/events", json={"name": "visit"})
    with SessionLocal() as db:
        # Pretend everyone together already sent a day's worth.
        db.query(RateLimitCounter).update({RateLimitCounter.count: 5000})
        db.commit()
    assert client.post("/events", json={"name": "visit"}).status_code == 429


def test_visitors_see_a_first_name_and_nothing_else(client):
    seller, student = register(client, "seller@wsu.edu"), register(client, "student@wsu.edu")
    client.patch("/users/me", headers=headers(seller), json={
        "name": "Avery Chen", "bio": "Hello", "major": "Biology", "school_year": "Junior", "major_visibility": "hidden",
    })
    item = create_listing(client, seller).json()["id"]
    wanted = client.post("/wanted", headers=headers(student), json={
        "title": "Python textbook", "category": "textbooks"}).json()["id"]
    user_id = my_id(client, seller)

    def people(token=None):
        sent = {"headers": headers(token)} if token else {}
        return [
            client.get(f"/users/{user_id}", **sent).json(),
            client.get(f"/listings/{item}", **sent).json()["owner"],
            client.get("/listings", **sent).json()[0]["owner"],
            client.get(f"/wanted/{wanted}", **sent).json()["matches"][0]["owner"],
        ]

    for person in people():
        assert (person["name"], person["bio"], person["major"], person["school_year"]) == ("Avery", "", None, None)
    for person in people(student):
        assert (person["name"], person["bio"], person["major"], person["school_year"]) == ("Avery Chen", "Hello", None, "Junior")
    chat = client.post("/conversations", headers=headers(student), json={"listing_id": item, "body": "Hi"}).json()
    assert chat["listing"]["owner"]["major"] is None


def test_a_sign_in_ends_after_six_months_even_with_visits(client):
    register(client)
    with SessionLocal() as db:
        db.query(AuthSession).one().created_at = utcnow() - timedelta(days=170)
        db.commit()
    assert client.post("/auth/refresh").status_code == 200
    with SessionLocal() as db:
        left = db.query(AuthSession).one().expires_at.replace(tzinfo=None) - utcnow().replace(tzinfo=None)
    assert timedelta(days=9) < left <= timedelta(days=10)
