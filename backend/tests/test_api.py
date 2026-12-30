from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pyvips import GValue, Image

from app import auth
from app.database import engine

CONSENT = {"terms_version": auth.TERMS_VERSION, "age_confirmed": True}


def register(client: TestClient, email: str = "new.coug@wsu.edu") -> str:
    response = client.post(
        "/auth/request-code",
        json={"email": email, "name": "New Coug", **CONSENT},
    )
    assert response.status_code == 200
    code = response.json()["debug_code"]

    response = client.post(
        "/auth/verify",
        json={"email": email, "code": code, **CONSENT},
    )
    assert response.status_code == 200
    return response.json()["token"]


def headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def create_listing(client: TestClient, token: str, **overrides):
    payload = {
        "title": "Modern Python textbook",
        "description": "Clean copy, available at the CUB.",
        "category": "textbooks",
        "listing_type": "sell",
        "price": 20,
        "image_urls": [],
    }
    payload.update(overrides)
    return client.post("/listings", headers=headers(token), json=payload)


def test_expiry_is_read_only_until_cleanup_and_owners_can_renew(client):
    from datetime import timedelta

    from sqlalchemy import event

    from app import cleanup
    from app.database import SessionLocal
    from app.models import Listing, ListingStatus, utcnow

    owner = register(client)
    item_id = create_listing(client, owner).json()["id"]
    ongoing_id = create_listing(client, owner, title="Indefinite listing").json()["id"]
    sold_id = create_listing(client, owner, title="Already sold").json()["id"]
    with SessionLocal() as db:
        for key in (item_id, sold_id):
            db.get(Listing, key).expires_at = utcnow() - timedelta(minutes=1)
        db.get(Listing, ongoing_id).expires_at = None
        db.get(Listing, sold_id).status = ListingStatus.sold
        db.commit()

    writes = []

    def record_writes(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith(("UPDATE", "INSERT", "DELETE")):
            writes.append(statement.split()[0])

    event.listen(engine, "before_cursor_execute", record_writes)
    try:
        assert [item["id"] for item in client.get("/listings").json()] == [ongoing_id]
        assert [item["id"] for item in client.get("/listings?status=sold").json()] == [sold_id]
        items = client.get("/listings/mine", headers=headers(owner)).json()
        assert next(row for row in items if row["id"] == item_id)["status"] == "archived"
        assert client.get(f"/listings/{item_id}").json()["status"] == "archived"
    finally:
        event.remove(engine, "before_cursor_execute", record_writes)
    assert not writes
    with SessionLocal() as db:
        assert db.get(Listing, item_id).status == ListingStatus.available
    buyer = register(client, "expiry.buyer@wsu.edu")
    for path, fields in [("/conversations", {"body": "Still available?"}), ("/offers", {"amount": 10})]:
        response = client.post(path, json={"listing_id": item_id, **fields}, headers=headers(buyer))
        assert response.status_code == 400
    cleanup.run()
    cleanup.run()
    with SessionLocal() as db:
        assert db.get(Listing, item_id).status == ListingStatus.archived
        assert db.get(Listing, sold_id).status == ListingStatus.sold
        assert db.get(Listing, ongoing_id).status == ListingStatus.available
    assert client.post(f"/listings/{item_id}/renew", headers=headers(owner)).status_code == 200
    assert item_id in {item["id"] for item in client.get("/listings").json()}


def test_security_headers_standalone_and_mounted(client, tmp_path):
    from app.site import create_site

    (tmp_path / "index.html").write_text("ZZU Thrift")
    with TestClient(create_site(tmp_path)) as site:
        for response in (client.get("/"), client.get("/auth/me"), site.get("/api/"),
                         site.get("/api/auth/me"), site.get("/login")):
            assert response.headers["x-content-type-options"] == "nosniff"
            assert response.headers["referrer-policy"] == "strict-origin-when-cross-origin"
            assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
        assert site.get("/login").headers["cache-control"] == "no-cache"
        assert "geolocation=()" in site.get("/").headers["permissions-policy"]
        assert "script-src 'self'" in site.get("/").headers["content-security-policy"]
        assert "frame-src https://wsuadmin.maps.arcgis.com;" in site.get("/").headers["content-security-policy"]
        assert client.get("/auth/me").headers["cache-control"] == "no-store"


def test_login_code_cannot_be_replayed(client: TestClient):
    issued = client.post(
        "/auth/request-code",
        json={"email": "once@wsu.edu", "name": "One Time", **CONSENT},
    )
    assert issued.status_code == 200
    payload = {"email": "once@wsu.edu", "code": issued.json()["debug_code"], **CONSENT}
    assert client.post("/auth/verify", json=payload).status_code == 200
    assert client.post("/auth/verify", json=payload).status_code == 401


def test_consent_requires_verified_email_and_current_terms(client):
    from app.database import SessionLocal
    from app.models import User

    email = "consent@wsu.edu"
    registration = {"email": email, "name": "Consent Test"}
    assert client.post("/auth/request-code", json=registration).status_code == 403
    assert client.post("/auth/request-code", json={**registration, "terms_version": auth.TERMS_VERSION}).status_code == 403
    issued = client.post("/auth/request-code", json={**registration, **CONSENT})
    assert issued.status_code == 200
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=email).one()
        assert user.terms_accepted_at is None and user.age_confirmed_at is None
    payload = {"email": email, "code": issued.json()["debug_code"]}
    assert client.post("/auth/verify", json=payload).status_code == 403
    assert client.post("/auth/verify", json={**payload, "terms_version": "old", "age_confirmed": True}).status_code == 403
    verified = client.post("/auth/verify", json={**payload, **CONSENT})
    assert verified.status_code == 200
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=email).one()
        assert user.terms_version == auth.TERMS_VERSION
        assert user.terms_accepted_at and user.age_confirmed_at
    # Someone who already agreed signs in with only the code.
    again = client.post("/auth/request-code", json={"email": email})
    returning = client.post("/auth/verify", json={"email": email, "code": again.json()["debug_code"]})
    assert returning.status_code == 200
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=email).one()
        user.terms_version = "old"
        db.commit()
    assert client.get("/auth/me", headers=headers(verified.json()["token"])).status_code == 401
    assert client.post("/auth/refresh").status_code == 401


def test_admin_removal_and_suspension_revoke_access(client):
    from app.database import SessionLocal
    from app.models import ModerationAction, User

    admin = register(client, "admin@wsu.edu")
    seller = register(client, "seller@wsu.edu")
    buyer = register(client, "buyer@wsu.edu")
    item_id = create_listing(client, seller).json()["id"]
    other_id = create_listing(client, seller, title="Other textbook").json()["id"]
    seller_id = client.get("/auth/me", headers=headers(seller)).json()["id"]
    case = {"reason": "Safety report 123"}
    with SessionLocal() as db:
        db.query(User).filter_by(email="admin@wsu.edu").one().is_admin = True
        db.commit()
    report = client.post("/reports", headers=headers(buyer), json={"target_type": "listing", "target_id": item_id, "reason": "Unsafe item"}).json()
    context_path = f"/admin/reports/{report['id']}/context"
    assert client.get(context_path, headers=headers(buyer)).status_code == 403
    assert client.get(context_path, headers=headers(admin)).json()["account_id"] == seller_id
    path = f"/admin/listings/{item_id}/remove"
    assert client.post(path, headers=headers(buyer), json=case).status_code == 403
    assert client.post(path, headers=headers(admin), json=case).status_code == 200
    assert client.get(f"/listings/{item_id}").status_code == 404
    assert client.post(f"/listings/{item_id}/renew", headers=headers(seller)).status_code == 404
    assert client.patch(f"/listings/{item_id}", headers=headers(seller), json={"title": "Repost"}).status_code == 404
    assert client.post(f"/admin/users/{seller_id}/suspend", headers=headers(admin), json=case).status_code == 200
    assert client.get("/auth/me", headers=headers(seller)).status_code == 401
    assert client.get(f"/listings/{other_id}").status_code == 404
    assert client.get(f"/users/{seller_id}").status_code == 404
    assert client.post(f"/admin/users/{seller_id}/restore", headers=headers(admin), json=case).status_code == 200
    assert client.get("/auth/me", headers=headers(seller)).status_code == 401
    with SessionLocal() as db:
        assert db.query(ModerationAction).count() == 3
    assert client.get("/admin/moderation-actions", headers=headers(buyer)).status_code == 403
    assert len(client.get("/admin/moderation-actions", headers=headers(admin)).json()) == 3


def test_verified_account_deletion_preserves_shared_records(client):
    from app.database import SessionLocal
    from app.delete_account import anonymize
    from app.models import Conversation, Listing, Message, User

    register(client, "operator@wsu.edu")
    token = register(client, "delete@wsu.edu")
    listing_id = create_listing(client, token).json()["id"]
    buyer = register(client, "deletion.buyer@wsu.edu")
    conversation = client.post("/conversations", headers=headers(buyer), json={"listing_id": listing_id, "body": "Can I meet at the CUB?"})
    assert conversation.status_code == 201
    with SessionLocal() as db:
        admin = db.query(User).filter_by(email="operator@wsu.edu").one()
        admin.is_admin = True
        user = db.query(User).filter_by(email="delete@wsu.edu").one()
        user_id = user.id
        anonymize(db, user, admin, "Deletion case 1")
        assert db.get(User, user_id).name == "Deleted account"
        assert db.get(User, user_id).email.endswith("@example.invalid")
        assert db.get(Listing, listing_id).title == "Removed listing"
        assert db.get(Listing, listing_id).deleted_at
        assert db.query(Conversation).filter_by(listing_id=listing_id).one()
        assert db.query(Message).one().body == "Can I meet at the CUB?"
    assert client.get("/auth/me", headers=headers(token)).status_code == 401
    assert client.get(f"/listings/{listing_id}").status_code == 404


def test_profile_edit_cannot_claim_arbitrary_avatar_url(client: TestClient):
    token = register(client, "avatar.guard@wsu.edu")
    invalid = client.patch(
        "/users/me",
        headers=headers(token),
        json={"avatar_url": "/uploads/unowned-listing.webp"},
    )
    assert invalid.status_code == 400
    profile = client.get("/auth/me", headers=headers(token))
    assert profile.status_code == 200
    assert profile.json()["avatar_url"] is None


def test_shared_rate_limit_is_persisted_across_database_sessions(client: TestClient):
    """Independent DB sessions consume the same quota, including rejected attempts."""
    from fastapi import HTTPException

    from app.database import SessionLocal
    from app.models import RateLimitCounter

    with SessionLocal() as first:
        auth.enforce_rate_limit("test-ip:198.51.100.1", 2, 600, db=first)
    with SessionLocal() as second:
        auth.enforce_rate_limit("test-ip:198.51.100.1", 2, 600, db=second)
    with SessionLocal() as third:
        with pytest.raises(HTTPException) as error:
            auth.enforce_rate_limit("test-ip:198.51.100.1", 2, 600, db=third)
    assert error.value.status_code == 429
    with SessionLocal() as db:
        assert db.query(RateLimitCounter).one().count == 3


def test_rate_limit_is_atomic_across_parallel_sessions(client: TestClient):
    """A burst across threads must not grant more than the global quota."""
    from concurrent.futures import ThreadPoolExecutor

    from fastapi import HTTPException

    from app.database import SessionLocal

    def one_request(_):
        with SessionLocal() as db:
            try:
                auth.enforce_rate_limit("parallel-ip:203.0.113.1", 1, 600, db=db)
                return 200
            except HTTPException as exc:
                return exc.status_code

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(one_request, range(6)))
    assert results.count(200) == 1
    assert results.count(429) == 5


@pytest.mark.parametrize("email", ["pending.student@wsu.edu", "pending.student@campus.wsu.edu"])
def test_wsu_verified_label_requires_completed_email_challenge(client: TestClient, email: str):
    from app.database import SessionLocal
    from app.models import User

    pending = client.post(
        "/auth/request-code", json={"email": email, "name": "Pending Student", **CONSENT}
    )
    assert pending.status_code == 200
    with SessionLocal() as db:
        user_id = db.query(User).filter_by(email=email).one().id
    before = client.get(f"/users/{user_id}")
    assert before.status_code == 200
    assert before.json()["verified_wsu"] is False

    verified = client.post(
        "/auth/verify", json={"email": email, "code": pending.json()["debug_code"], **CONSENT}
    )
    assert verified.status_code == 200
    after = client.get(f"/users/{user_id}")
    assert after.json()["verified_wsu"] is True


def test_health(client: TestClient):
    response = client.get("/")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_rejects_non_wsu_registration(client: TestClient):
    response = client.post(
        "/auth/request-code",
        json={"email": "student@example.com", "name": "Not a Coug", **CONSENT},
    )

    assert response.status_code == 403


def test_authenticated_user_can_create_and_browse_listing(client: TestClient):
    token = register(client)
    response = client.post(
        "/listings",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "title": "Modern Python textbook",
            "description": "Clean copy, available at the CUB.",
            "category": "textbooks",
            "listing_type": "sell",
            "price": 20,
            "image_urls": [],
        },
    )

    assert response.status_code == 201
    assert response.json()["title"] == "Modern Python textbook"

    response = client.get("/listings", params={"q": "Python"})
    assert response.status_code == 200
    assert [listing["title"] for listing in response.json()] == ["Modern Python textbook"]

    duplicate = client.post(
        "/listings",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "title": "Modern Python textbook",
            "description": "Duplicate copy",
            "category": "textbooks",
            "listing_type": "sell",
            "price": 20,
            "image_urls": [],
        },
    )
    assert duplicate.status_code == 409


def photo(width, height):
    return Image.black(width, height, bands=3).new_from_image([152, 30, 50]).copy(interpretation="srgb")


def test_student_can_customize_profile_and_upload_photo(client: TestClient):
    token = register(client, "profile.coug@wsu.edu")
    response = client.patch(
        "/users/me",
        headers=headers(token),
        json={
            "name": "Profile Coug",
            "bio": "Usually listing textbooks and dorm gear.",
            "major": "Computer Science",
            "school_year": "Junior",
        },
    )

    assert response.status_code == 200
    assert response.json()["major"] == "Computer Science"
    assert response.json()["school_year"] == "Junior"

    payload = photo(1200, 800).pngsave_buffer()
    response = client.post(
        "/users/me/avatar",
        headers=headers(token),
        files={"file": ("profile.png", payload, "image/png")},
    )

    assert response.status_code == 200
    assert response.json()["avatar_url"].endswith(".webp")

    public = client.get(f"/users/{response.json()['id']}", headers=headers(register(client, "visitor@wsu.edu")))
    assert public.status_code == 200
    assert public.json()["major"] == "Computer Science"
    assert public.json()["school_year"] == "Junior"
    assert public.json()["avatar_url"] == response.json()["avatar_url"]


def test_profile_privacy_respects_public_wsu_and_hidden_fields(client: TestClient):
    owner = register(client, "private.profile@wsu.edu")
    viewer = register(client, "profile.viewer@wsu.edu")
    owner_id = client.get("/auth/me", headers=headers(owner)).json()["id"]
    updated = client.patch(
        "/users/me",
        headers=headers(owner),
        json={
            "bio": "Private bio",
            "major": "Computer Science",
            "school_year": "Senior",
            "bio_visibility": "hidden",
            "major_visibility": "wsu",
            "school_year_visibility": "hidden",
        },
    )
    assert updated.status_code == 200
    anonymous = client.get(f"/users/{owner_id}").json()
    assert anonymous["bio"] == ""
    assert anonymous["major"] is None
    assert anonymous["school_year"] is None
    wsu_view = client.get(f"/users/{owner_id}", headers=headers(viewer)).json()
    assert wsu_view["bio"] == ""
    assert wsu_view["major"] == "Computer Science"
    assert wsu_view["school_year"] is None


def test_completed_buyer_can_leave_detailed_review(client: TestClient):
    seller = register(client, "review.seller@wsu.edu")
    buyer = register(client, "review.buyer@wsu.edu")
    listing_id = create_listing(client, seller).json()["id"]
    seller_id = client.get("/auth/me", headers=headers(seller)).json()["id"]
    buyer_id = client.get("/auth/me", headers=headers(buyer)).json()["id"]
    assert client.post(
        "/conversations",
        headers=headers(buyer),
        json={"listing_id": listing_id, "body": "I can meet today"},
    ).status_code == 201
    assert client.patch(
        f"/listings/{listing_id}",
        headers=headers(seller),
        json={"status": "sold", "sold_to_user_id": buyer_id},
    ).status_code == 200
    review = client.post(
        f"/users/{seller_id}/ratings",
        headers=headers(buyer),
        json={
            "listing_id": listing_id,
            "stars": 5,
            "communication": 5,
            "accuracy": 4,
            "reliability": 5,
            "comment": "Clear and easy handoff.",
        },
    )
    assert review.status_code == 201
    assert review.json()["accuracy"] == 4
    alerts = client.get("/notifications", headers=headers(seller)).json()
    assert any(item["kind"] == "review" for item in alerts)


def test_login_does_not_reveal_unknown_account(client: TestClient):
    known = client.post(
        "/auth/request-code",
        json={"email": "known@wsu.edu", "name": "Known User", **CONSENT},
    )
    unknown = client.post("/auth/request-code", json={"email": "unknown@wsu.edu"})
    assert known.status_code == unknown.status_code == 200
    assert known.json()["message"] == unknown.json()["message"]
    assert "known@" not in known.json()["message"]
    assert "unknown@" not in unknown.json()["message"]


def test_login_code_locks_after_five_wrong_attempts(client: TestClient):
    response = client.post(
        "/auth/request-code", json={"email": "lockout@wsu.edu", "name": "Lock Out", **CONSENT}
    )
    code = response.json()["debug_code"]
    for _ in range(5):
        assert (
            client.post(
                "/auth/verify", json={"email": "lockout@wsu.edu", "code": "000000", **CONSENT}
            ).status_code
            == 401
        )
    assert (
        client.post("/auth/verify", json={"email": "lockout@wsu.edu", "code": code, **CONSENT}).status_code
        == 401
    )


def test_structured_filters_and_soft_delete(client: TestClient):
    token = register(client, "seller@wsu.edu")
    response = create_listing(
        client,
        token,
        condition="like_new",
        course_code="CPTS 121",
        brand="Pearson",
        pickup_area="Chinook Student Center",
        negotiable=True,
    )
    listing_id = response.json()["id"]
    filtered = client.get("/listings", params={"condition": "like_new", "course_code": "CPTS"})
    assert [item["id"] for item in filtered.json()] == [listing_id]
    pickup_filtered = client.get("/listings", params={"pickup_area": "Chinook"})
    assert [item["id"] for item in pickup_filtered.json()] == [listing_id]
    assert client.delete(f"/listings/{listing_id}", headers=headers(token)).status_code == 204
    assert client.get(f"/listings/{listing_id}").status_code == 404


def test_rejects_fake_image_with_image_extension(client: TestClient):
    token = register(client, "photos@wsu.edu")
    response = client.post(
        "/listings/upload",
        headers=headers(token),
        files={"file": ("fake.jpg", b"not an image", "image/jpeg")},
    )
    assert response.status_code == 400


def test_block_prevents_starting_conversation(client: TestClient):
    seller = register(client, "blocked.seller@wsu.edu")
    buyer = register(client, "blocking.buyer@wsu.edu")
    listing_id = create_listing(client, seller).json()["id"]
    seller_id = client.get("/auth/me", headers=headers(seller)).json()["id"]
    assert client.post(f"/users/{seller_id}/block", headers=headers(buyer)).status_code == 201
    response = client.post(
        "/conversations",
        headers=headers(buyer),
        json={"listing_id": listing_id, "body": "Hello"},
    )
    assert response.status_code == 403


def test_report_saved_search_notification_and_offer_permissions(client: TestClient):
    buyer = register(client, "alert.buyer@wsu.edu")
    seller = register(client, "alert.seller@wsu.edu")
    assert (
        client.post(
            "/saved-searches",
            headers=headers(buyer),
            json={"name": "Python books", "query": "python", "category": "textbooks"},
        ).status_code
        == 201
    )
    listing_id = create_listing(client, seller).json()["id"]
    alerts = client.get("/notifications", headers=headers(buyer)).json()
    assert any(item["kind"] == "saved_search_match" for item in alerts)

    report = client.post(
        "/reports",
        headers=headers(buyer),
        json={"target_type": "listing", "target_id": listing_id, "reason": "misleading"},
    )
    assert report.status_code == 201

    offer = client.post(
        "/offers",
        headers=headers(buyer),
        json={"listing_id": listing_id, "amount": 15, "message": "Can meet today"},
    )
    assert offer.status_code == 201
    assert offer.json()["expires_at"] is not None
    offer_id = offer.json()["id"]
    assert client.post(f"/offers/{offer_id}/accept", headers=headers(buyer)).status_code == 400
    counter = client.post(
        f"/offers/{offer_id}/counter",
        headers=headers(seller),
        json={"amount": 20, "message": "I can do 20"},
    )
    assert counter.status_code == 200
    assert counter.json()["amount"] == 20
    assert counter.json()["last_offered_by"] == "seller"
    assert counter.json()["counter_count"] == 1
    assert client.post(f"/offers/{offer_id}/accept", headers=headers(seller)).status_code == 400
    accepted = client.post(f"/offers/{offer_id}/accept", headers=headers(buyer))
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "accepted"


def test_offer_confirmation_is_idempotent(client: TestClient):
    buyer = register(client, "atomic.buyer@wsu.edu")
    seller = register(client, "atomic.seller@wsu.edu")
    listing_id = create_listing(client, seller).json()["id"]
    offer = client.post(
        "/offers",
        headers=headers(buyer),
        json={"listing_id": listing_id, "amount": 15},
    )
    assert offer.status_code == 201
    offer_id = offer.json()["id"]

    accepted = client.post(f"/offers/{offer_id}/accept", headers=headers(seller))
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "accepted"

    buyer_confirm = client.post(f"/offers/{offer_id}/confirm", headers=headers(buyer))
    assert buyer_confirm.status_code == 200
    assert buyer_confirm.json()["buyer_confirmed"] is True
    assert buyer_confirm.json()["status"] == "accepted"
    repeat = client.post(f"/offers/{offer_id}/confirm", headers=headers(buyer))
    assert repeat.status_code == 200
    assert repeat.json()["status"] == "accepted"

    seller_confirm = client.post(f"/offers/{offer_id}/confirm", headers=headers(seller))
    assert seller_confirm.status_code == 200
    assert seller_confirm.json()["status"] == "completed"
    again = client.post(f"/offers/{offer_id}/confirm", headers=headers(seller))
    assert again.status_code == 200
    assert again.json()["status"] == "completed"

    listing = client.get(f"/listings/{listing_id}").json()
    assert listing["status"] == "sold"

    from app.database import SessionLocal
    from app.models import ProductEvent

    with SessionLocal() as db:
        assert db.query(ProductEvent).filter_by(name="transaction").count() == 1


def test_expiration_sweep_does_not_change_accepted_offers(client: TestClient):
    from datetime import timedelta

    from app.database import SessionLocal
    from app.models import Offer, utcnow

    buyer = register(client, "expiry.buyer@wsu.edu")
    seller = register(client, "expiry.seller@wsu.edu")
    listing_id = create_listing(client, seller).json()["id"]
    response = client.post(
        "/offers",
        headers=headers(buyer),
        json={"listing_id": listing_id, "amount": 10},
    )
    assert response.status_code == 201
    offer_id = response.json()["id"]
    assert client.post(f"/offers/{offer_id}/accept", headers=headers(seller)).status_code == 200
    with SessionLocal() as db:
        offer = db.get(Offer, offer_id)
        offer.expires_at = utcnow() - timedelta(hours=1)
        db.commit()
    offers = client.get("/offers", headers=headers(buyer))
    assert offers.status_code == 200
    assert next(o for o in offers.json() if o["id"] == offer_id)["status"] == "accepted"


def test_offers_name_the_item_and_both_people(client: TestClient):
    from app.database import SessionLocal
    from app.models import Listing, ListingImage, utcnow

    buyer = register(client, "named.buyer@wsu.edu")
    seller = register(client, "named.seller@wsu.edu")
    listing_id = create_listing(client, seller).json()["id"]
    with SessionLocal() as db:
        db.query(ListingImage).filter_by(listing_id=listing_id).delete()
        db.add(ListingImage(listing_id=listing_id, url="/uploads/sample.webp", position=0))
        title = db.get(Listing, listing_id).title
        db.commit()
    client.post("/offers", headers=headers(buyer), json={"listing_id": listing_id, "amount": 10})

    [offer] = client.get("/offers", headers=headers(seller)).json()
    assert offer["title"] == title
    assert offer["cover"]["url"].endswith("/uploads/sample.webp")
    assert set(offer["buyer"]) == set(offer["seller"]) == {"id", "name"}
    assert (offer["buyer"]["id"], offer["seller"]["id"]) == (offer["buyer_id"], offer["seller_id"])

    # Once the listing is removed, its photo is gone from the offer too.
    with SessionLocal() as db:
        db.get(Listing, listing_id).deleted_at = utcnow()
        db.commit()
    [offer] = client.get("/offers", headers=headers(buyer)).json()
    assert (offer["title"], offer["cover"]) == (title, None)


def sign_in(client: TestClient, email: str, **choices):
    sent = client.post("/auth/request-code", json={"email": email, "name": "Session Coug", **CONSENT})
    return client.post("/auth/verify", json={"email": email, "code": sent.json()["debug_code"], **CONSENT, **choices})


def refresh_with(client: TestClient, key: str):
    client.cookies.clear()
    client.cookies.set("zzu_refresh", key, path="/auth")
    response = client.post("/auth/refresh")
    return response, response.cookies.get("zzu_refresh")


def test_refresh_rotation_and_logout_revocation(client: TestClient):
    sign_in(client, "session@wsu.edu")
    first = client.cookies.get("zzu_refresh")
    # Two tabs opened together, or a page closed before the answer came: the same key gets the same successor.
    refreshed, second = refresh_with(client, first)
    assert refreshed.status_code == 200 and second != first
    assert refresh_with(client, first)[1] == second
    # Once the new key has been used, the oldest one is dead.
    refreshed, third = refresh_with(client, second)
    assert refreshed.status_code == 200 and third not in (first, second)
    assert refresh_with(client, first)[0].status_code == 401
    token = refreshed.json()["token"]
    exported = client.get("/users/me/export", headers=headers(token))
    assert exported.status_code == 200 and "token_hash" not in exported.text
    assert client.post("/auth/logout", headers=headers(token)).status_code == 204
    assert client.get("/auth/me", headers=headers(token)).status_code == 401
    assert refresh_with(client, third)[0].status_code == refresh_with(client, second)[0].status_code == 401


@pytest.mark.parametrize(("choice", "length", "cookie_age"), [
    ({}, timedelta(days=30), "Max-Age=2592000"),
    ({"remember": False}, timedelta(hours=12), None),
])
def test_each_visit_restarts_the_time_a_sign_in_lasts(client: TestClient, choice, length, cookie_age):
    from app.database import SessionLocal
    from app.models import AuthSession, utcnow

    def left():
        with SessionLocal() as db:
            return db.query(AuthSession).one().expires_at.replace(tzinfo=None) - utcnow().replace(tzinfo=None)

    def check(response):
        cookie = response.headers["set-cookie"]
        assert (cookie_age in cookie) if cookie_age else ("max-age" not in cookie.lower() and "expires" not in cookie.lower())
        assert timedelta(0) <= length - left() < timedelta(minutes=1)

    check(sign_in(client, "visits@wsu.edu", **choice))
    with SessionLocal() as db:
        db.query(AuthSession).one().expires_at = utcnow() + timedelta(minutes=5)
        db.commit()
    check(client.post("/auth/refresh"))
    with SessionLocal() as db:
        db.query(AuthSession).one().expires_at = utcnow() - timedelta(seconds=1)
        db.commit()
    assert client.post("/auth/refresh").status_code == 401


def test_basic_text_moderation(client: TestClient):
    token = register(client, "moderation@wsu.edu")
    response = create_listing(client, token, title="Vape for sale")
    assert response.status_code == 422


def test_uploaded_images_are_decoded_and_owned(client: TestClient):
    owner = register(client, "image.owner@wsu.edu")
    other = register(client, "image.other@wsu.edu")
    image = photo(2, 2).pngsave_buffer()
    uploaded = client.post(
        "/listings/upload",
        headers=headers(owner),
        files={"file": ("item.png", image, "image/png")},
    )
    assert uploaded.status_code == 200
    url = uploaded.json()["url"]
    assert url.endswith(".webp")
    assert create_listing(client, other, image_urls=[url]).status_code == 400
    assert create_listing(client, owner, image_urls=[url]).status_code == 201


def test_v1_catalog_and_search(client: TestClient):
    token = register(client)
    for title, description, price in [
        ("Futon", "Folds flat", 20),
        ("Blue desk", "Fits next to a futon", 10),
        ("Sofa", "Two seats", 5),
    ]:
        response = create_listing(
            client, token, title=title, description=description, category="furniture",
            price=price, condition="poor",
        )
        assert response.status_code == 201
    create_listing(client, token, title="Futon manual", price=1)

    def titles(**params):
        response = client.get("/listings", params={"category": "furniture", **params})
        assert response.status_code == 200
        return [item["title"] for item in response.json()]

    assert titles(search="futon", condition="poor") == ["Futon", "Blue desk", "Sofa"]
    assert titles(q="futon", sort="price_asc") == ["Sofa", "Blue desk", "Futon"]
    assert titles(q="futon", limit=1, offset=1) == ["Blue desk"]
    assert titles(q="futon", condition="good") == []


def test_single_origin_refresh_logout_and_routes(tmp_path: Path):
    from app.site import create_site

    (tmp_path / "index.html").write_text("ZZU Thrift web")
    with TestClient(create_site(tmp_path)) as browser:
        assert browser.get("/listing/12").text == "ZZU Thrift web"
        assert browser.get("/assets/missing.js").status_code == 404
        assert browser.get("/api/missing").status_code == 404
        email = "preview@wsu.edu"
        issued = browser.post("/api/auth/request-code", json={"email": email, "name": "Test", **CONSENT})
        verified = browser.post(
            "/api/auth/verify", json={"email": email, "code": issued.json()["debug_code"], **CONSENT}
        )
        assert verified.status_code == 200
        assert "Path=/api/auth" in verified.headers["set-cookie"]
        assert verified.headers["cache-control"] == "no-store"
        renewed = browser.post("/api/auth/refresh")
        assert renewed.status_code == 200
        response = browser.post("/api/auth/logout", headers=headers(renewed.json()["token"]))
        assert response.status_code == 204
        assert "zzu_refresh" not in browser.cookies


def test_resend_sign_in_and_notifications(client, monkeypatch):
    import httpx

    from app import mail

    calls = []

    def capture(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(200, request=httpx.Request("POST", url), json={"id": "test"})

    monkeypatch.setattr(mail.httpx, "post", capture)
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", "fake-key")
    monkeypatch.setenv("RESEND_FROM", "test@example.org")
    monkeypatch.setattr(auth, "DEBUG", False)
    email = "sample@wsu.edu"
    response = client.post("/auth/request-code", json={"email": email, "name": "Sam", **CONSENT})
    assert response.status_code == 200 and "debug_code" not in response.json()
    url, options = calls[0]
    assert url == "https://api.resend.com/emails"
    assert options["headers"]["Authorization"] == "Bearer fake-key"
    assert options["json"]["to"] == [email]
    assert options["json"]["from"] == "test@example.org"
    code = next(word for word in options["json"]["text"].split() if word.isdigit())
    assert code not in options["json"]["subject"]
    assert client.post("/auth/verify", json={"email": email, "code": code, **CONSENT}).status_code == 200
    monkeypatch.setenv("EMAIL_NOTIFICATIONS", "false")
    auth.send_notification_email(email, "Test", "Muted", "See the listing", "/listing/1")
    assert len(calls) == 1
    monkeypatch.setenv("EMAIL_NOTIFICATIONS", "true")
    auth.send_notification_email(email, "Test", "New match", "See the listing", "/listing/1")
    assert len(calls) == 2 and "New match" in calls[1][1]["json"]["text"]


def test_resend_config_and_private_errors(monkeypatch, caplog):
    import httpx

    from app import mail

    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="RESEND_API_KEY"):
        mail.validate_mail_config()
    monkeypatch.setenv("RESEND_API_KEY", "fake-secret")
    monkeypatch.setenv("RESEND_FROM", "onboarding@resend.dev")
    with pytest.raises(RuntimeError, match="verified sending domain"):
        mail.validate_mail_config()
    monkeypatch.setenv("RESEND_FROM", "test@example.org")
    mail.validate_mail_config()

    def reject(url, **kwargs):
        return httpx.Response(429, request=httpx.Request("POST", url), text="private response")

    monkeypatch.setattr(mail.httpx, "post", reject)
    auth.send_code_email("student@wsu.edu", "123456")
    assert "HTTP 429" in caplog.text
    for secret in ("fake-secret", "private response", "student@wsu.edu", "123456"):
        assert secret not in caplog.text


@pytest.mark.parametrize(
    ("size", "orientation", "widths", "ratio"),
    [
        ((2048, 1024), 1, [400, 800, 1600], 0.5),
        ((1920, 960), 6, [400, 800, 960], 2),
        ((192, 96), 1, [192], 0.5),
    ],
)
def test_responsive_images_round_trip(client, size, orientation, widths, ratio):
    from datetime import timedelta

    from app import cleanup
    from app.database import SessionLocal
    from app.models import MediaAsset, utcnow

    source = photo(*size)
    source.set_type(GValue.gint_type, "orientation", orientation)
    source.set_type(GValue.gstr_type, "exif-ifd0-Artist", "Test metadata")
    raw = source.jpegsave_buffer()
    assert b"Test metadata" in raw
    files = {"file": ("item.jpg", raw, "image/jpeg")}
    assert client.post("/listings/upload", files=files).status_code == 401
    owner = register(client)
    response = client.post("/listings/upload", headers=headers(owner), files=files)
    assert response.status_code == 200
    image = response.json()
    assert [variant["width"] for variant in image["variants"]] == widths
    assert image["variants"][-1]["url"] == image["url"]
    for variant in image["variants"]:
        fetched = client.get(variant["url"])
        assert fetched.status_code == 200
        assert fetched.content[8:12] == b"WEBP"
        decoded = Image.webpload_buffer(fetched.content)
        assert (decoded.width, decoded.height) == (variant["width"], int(variant["width"] * ratio))
        assert not decoded.get_typeof("exif-data")
        assert b"Test metadata" not in fetched.content

    created = create_listing(client, owner, image_urls=[image["url"]])
    assert created.status_code == 201
    detail_path = f"/listings/{created.json()['id']}"
    for listing in (created.json(), client.get(detail_path).json(), client.get("/listings").json()[0]):
        assert listing["images"][0]["url"] == image["url"]
        assert listing["images"][0]["variants"] == image["variants"]

    # Unclaiming one media asset must let the daily cleanup remove every size.
    removed = client.patch(detail_path, headers=headers(owner), json={"image_urls": []})
    assert removed.status_code == 200
    with SessionLocal() as db:
        asset = db.query(MediaAsset).filter_by(url=image["url"]).one()
        asset.created_at = utcnow() - timedelta(days=2)
        db.commit()
    cleanup.run()
    for variant in image["variants"]:
        assert client.get(variant["url"]).status_code == 404


def test_legacy_listing_image_keeps_its_original_url(client):
    from app.database import SessionLocal
    from app.models import ListingImage

    listing = create_listing(client, register(client)).json()
    original = "/uploads/1234567890abcdef12345678.webp"
    with SessionLocal() as db:
        db.add(ListingImage(listing_id=listing["id"], url=original, position=0))
        db.commit()
    result = client.get(f"/listings/{listing['id']}").json()["images"][0]
    assert result["url"] == original
    assert result["variants"] == []


def test_bad_or_oversized_image_rejected(client, monkeypatch):
    from app import photos

    owner = register(client)
    monkeypatch.setattr(photos, "MAX_IMAGE_PIXELS", 256)
    for encoder, size in [("GIF", (8, 8)), ("PNG", (20, 20))]:
        stream = photo(*size).write_to_buffer("." + encoder.lower())
        response = client.post(
            "/listings/upload", headers=headers(owner),
            files={"file": ("photo.png", stream, "image/png")},
        )
        assert response.status_code == 400


def test_s3_listing_variants_and_partial_rollback():
    from unittest.mock import Mock

    from app.storage import S3Storage, variant_urls

    store = S3Storage.__new__(S3Storage)
    store.prefix = "https://example.org/bucket/listings"
    store.bucket = "example"
    store.client = Mock()
    image = photo(1000, 500)
    url = store.save_listing(image)
    writes = [call.kwargs for call in store.client.put_object.call_args_list]
    assert all(obj["ContentType"] == "image/webp" for obj in writes)
    assert list(variant_urls(url).values()) == [
        f"https://example.org/bucket/{obj['Key']}" for obj in writes
    ]
    store.delete(url.rsplit("/", 1)[1])
    store.delete("https://elsewhere.example.org/uploads/old.jpg")
    store.client.delete_object.assert_not_called()
    store.delete(url)
    assert [call.kwargs["Key"] for call in store.client.delete_object.call_args_list] == [
        obj["Key"] for obj in writes
    ]
    store.client.reset_mock()
    store.client.put_object.side_effect = [None, OSError("interrupted")]
    with pytest.raises(OSError, match="interrupted"):
        store.save_listing(image)
    deleted = {call.kwargs["Key"] for call in store.client.delete_object.call_args_list}
    assert all(call.kwargs["Key"] in deleted for call in store.client.put_object.call_args_list)


def test_web_build_preloads_only_relevant_assets_and_compresses_static_files(tmp_path):
    from app.site import create_site

    (tmp_path / "index.html").write_text("ZZU Thrift")
    assets = tmp_path / "assets"
    assets.mkdir()
    for name in ("Home", "ListingDetail", "Login"):
        (assets / f"{name}-abc.js").write_text("const x = 1;" * 120)
    with TestClient(create_site(tmp_path)) as browser:
        home = browser.get("/").headers["link"]
        assert "Home-abc.js" in home and "/api/" not in home and "Login-" not in home
        assert "listings?limit" not in browser.get("/?q=test").headers["link"]
        assert "ListingDetail-abc.js" in browser.get("/listing/7").headers["link"]
        asset = browser.get("/assets/Home-abc.js", headers={"Accept-Encoding": "gzip"})
        assert asset.headers["content-encoding"] == "gzip"
        assert "immutable" in asset.headers["cache-control"]
        assert browser.get("/api/listings").headers["cache-control"] == "no-store"


def assert_socket_rejected(client, path, code=4401, **kwargs):
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect) as denied, client.websocket_connect(path, **kwargs):
        pytest.fail("WebSocket handshake unexpectedly succeeded")
    assert denied.value.code == code


def test_websocket_ticket_requires_bearer_and_trusted_origin(client, monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    token = register(client)
    # A valid refresh cookie alone cannot mint a ticket.
    assert client.post("/auth/ws-ticket").status_code == 401
    assert client.post("/auth/ws-ticket", headers=headers("invalid")).status_code == 401
    foreign = {"Origin": "https://other.example.org"}
    denied = client.post("/auth/ws-ticket", headers={**headers(token), **foreign})
    assert denied.status_code == 403
    assert_socket_rejected(client, "/ws")
    assert_socket_rejected(client, "/ws?token=unsupported")
    assert_socket_rejected(client, "/ws?ticket=unknown")

    for origin in ["http://localhost:5173", "http://127.0.0.1:5173"]:
        issued = client.post("/auth/ws-ticket", headers={**headers(token), "Origin": origin})
        assert issued.status_code == 200
        assert issued.headers["cache-control"] == "no-store"
        assert issued.json()["expires_in"] == 30
        ticket = issued.json()["ticket"]
        assert len(ticket) >= 32 and "." not in ticket
        path = f"/ws?ticket={ticket}"
        assert_socket_rejected(client, path, code=4403, headers=foreign)
        with client.websocket_connect(path, headers={"Origin": origin}) as socket:
            socket.send_json({"type": "typing", "conversation_id": 1, "typing": True})
        assert_socket_rejected(client, path)


def test_websocket_ticket_and_access_expiry(client, monkeypatch):
    from app import ws

    token = register(client)
    start = ws.monotonic()
    monkeypatch.setattr(ws, "monotonic", lambda: start)
    issued = client.post("/auth/ws-ticket", headers=headers(token)).json()
    monkeypatch.setattr(ws, "monotonic", lambda: start + 30)
    assert_socket_rejected(client, f"/ws?ticket={issued['ticket']}")

    issued = client.post("/auth/ws-ticket", headers=headers(token)).json()
    # An access token can expire before its ticket. Advance only the grant clock.
    from types import SimpleNamespace

    monkeypatch.setattr(auth, "time", SimpleNamespace(time=lambda: ws.time() + 3600))
    assert_socket_rejected(client, f"/ws?ticket={issued['ticket']}")


def test_websocket_logout_closes_socket_and_revokes_pending_ticket(client):
    token = register(client)
    issued = client.post("/auth/ws-ticket", headers=headers(token)).json()
    pending = client.post("/auth/ws-ticket", headers=headers(token)).json()
    with client.websocket_connect(f"/ws?ticket={issued['ticket']}") as socket:
        assert client.post("/auth/logout", headers=headers(token)).status_code == 204
        assert socket.receive()["code"] == 4401
    assert_socket_rejected(client, f"/ws?ticket={pending['ticket']}")
    assert client.post("/auth/ws-ticket", headers=headers(token)).status_code == 401


def test_websocket_ticket_rechecks_session_expiry(client):
    from datetime import timedelta

    from app.database import SessionLocal
    from app.models import AuthSession, utcnow

    token = register(client)
    issued = client.post("/auth/ws-ticket", headers=headers(token)).json()
    with SessionLocal() as db:
        db.query(AuthSession).one().expires_at = utcnow() - timedelta(seconds=1)
        db.commit()
    assert_socket_rejected(client, f"/ws?ticket={issued['ticket']}")
    assert client.post("/auth/ws-ticket", headers=headers(token)).status_code == 401


def test_websocket_ticket_is_bounded_and_consumed_atomically(monkeypatch):
    from collections import OrderedDict
    from concurrent.futures import ThreadPoolExecutor

    from app import ws

    monkeypatch.setattr(ws, "_tickets", OrderedDict())
    monkeypatch.setattr(ws, "MAX_TICKETS", 2)
    grant = auth.AccessGrant(user_id=1, session_id=2, expires_at=ws.time() + 60)
    oldest, second, newest = (ws.issue_ticket(grant) for _ in range(3))
    assert ws.consume_ticket(oldest) is None
    assert ws.consume_ticket(second) == grant
    with ThreadPoolExecutor(max_workers=4) as workers:
        attempts = list(workers.map(ws.consume_ticket, [newest] * 8))
    assert attempts.count(grant) == 1
    assert attempts.count(None) == 7


def test_readiness_requires_database(client, monkeypatch):
    from sqlalchemy.exc import SQLAlchemyError

    assert client.get("/ready").status_code == 200

    def offline():
        raise SQLAlchemyError("private connection details")

    monkeypatch.setattr(engine, "connect", offline)
    response = client.get("/ready")
    assert response.status_code == 503
    assert "private" not in response.text
    assert client.get("/").status_code == 200


@pytest.mark.parametrize("endpoint", ["/users/me/avatar", "/listings/upload"])
def test_uploads_reject_unsupported_format_with_png_name(client, endpoint):
    token = register(client, "image.check@wsu.edu")
    payload = photo(8, 8).tiffsave_buffer()
    response = client.post(
        endpoint,
        headers=headers(token),
        files={"file": ("profile.png", payload, "image/png")},
    )
    assert response.status_code == 400


@pytest.mark.parametrize("extension", [".jpg", ".png", ".webp"])
def test_photo_formats_crop_to_center_and_reject_truncated_files(extension):
    from fastapi import HTTPException

    from app.photos import decode_photo, webp

    # The middle third should fill the avatar without stretching either outer band.
    blue = photo(64, 64).new_from_image([0, 0, 255])
    red = blue.new_from_image([255, 0, 0])
    source = red.join(blue, "horizontal").join(red, "horizontal")
    raw = source.write_to_buffer(extension)
    result = Image.webpload_buffer(webp(decode_photo(raw, avatar=True), quality=86))
    assert (result.width, result.height) == (800, 800)
    for x in (80, 400, 720):
        assert result.getpoint(x, 400)[2] > 220
    with pytest.raises(HTTPException) as error:
        decode_photo(raw[:len(raw) // 2])
    assert error.value.status_code == 400
