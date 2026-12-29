"""Operations pages: finding members and items, and hearing about reports."""

from pyvips import Image
from test_api import create_listing, headers, register
from test_reliability import make_admin, me

from app import auth

CASE = {"reason": "Breaks the rules"}


def staff(client):
    token = register(client, "admin@wsu.edu")
    make_admin("admin@wsu.edu")
    return token


def wanted(client, token, title="Mini fridge"):
    return client.post("/wanted", headers=headers(token), json={"title": title, "category": "dorm"}).json()["id"]


def test_operations_lists_are_for_admins_only(client):
    student = register(client)
    post = wanted(client, student)
    for path in ("members", "listings", "wanted"):
        assert client.get(f"/admin/{path}").status_code == 401
        assert client.get(f"/admin/{path}", headers=headers(student)).status_code == 403
    assert client.post(f"/admin/wanted/{post}/remove", headers=headers(student), json=CASE).status_code == 403


def test_admin_finds_members_by_name_email_or_status(client):
    admin, seller = staff(client), register(client, "seller@wsu.edu")
    register(client, "other_one@wsu.edu")
    seller_id = me(client, seller)["id"]
    create_listing(client, seller)
    wanted(client, seller)

    def find(**params):
        return client.get("/admin/members", headers=headers(admin), params=params).json()

    assert find()["total"] == 3
    # An underscore is a wildcard in SQL unless it is escaped.
    assert [row["email"] for row in find(q="_")["items"]] == ["other_one@wsu.edu"]
    row = find(q="SELLER@")["items"][0]
    assert (row["id"], row["listing_count"], row["wanted_count"], row["suspended_at"]) == (seller_id, 1, 1, None)
    assert not {"login_code_hash", "bio"} & row.keys()

    client.post(f"/admin/users/{seller_id}/suspend", headers=headers(admin), json=CASE)
    assert [row["id"] for row in find(suspended=True)["items"]] == [seller_id]


def test_admin_lists_are_paged(client):
    admin = staff(client)
    for n in range(3):
        register(client, f"coug{n}@wsu.edu")
    pages = [client.get("/admin/members", headers=headers(admin), params={"offset": n, "limit": 2}).json() for n in (0, 2)]
    assert [page["total"] for page in pages] == [4, 4]
    assert len({row["id"] for page in pages for row in page["items"]}) == 4


def test_admin_finds_and_removes_listings(client):
    admin, seller = staff(client), register(client, "seller@wsu.edu")
    item = create_listing(client, seller, title="Desk lamp").json()["id"]
    create_listing(client, seller, title="Winter coat")

    def find(q):
        return client.get("/admin/listings", headers=headers(admin), params={"q": q}).json()

    assert find("seller@")["total"] == 2
    row = find("lamp")["items"][0]
    assert (row["id"], row["owner_email"], row["status"]) == (item, "seller@wsu.edu", "available")
    client.post(f"/admin/listings/{item}/remove", headers=headers(admin), json=CASE)
    assert find("lamp") == {"total": 0, "items": []}


def test_admin_removes_one_wanted_post_and_leaves_the_account_alone(client):
    admin, student = staff(client), register(client)
    post, other = wanted(client, student), wanted(client, student, "Desk chair")
    path = f"/admin/wanted/{post}/remove"
    assert client.post(path, headers=headers(admin), json={"reason": " "}).status_code == 422
    assert client.post("/admin/wanted/999/remove", headers=headers(admin), json=CASE).status_code == 404
    assert client.post(path, headers=headers(admin), json=CASE).status_code == 200
    assert client.post(path, headers=headers(admin), json=CASE).status_code == 404

    assert [row["id"] for row in client.get("/wanted").json()] == [other]
    assert client.get(f"/wanted/{post}").status_code == 404
    assert [row["id"] for row in client.get("/admin/wanted", headers=headers(admin)).json()["items"]] == [other]
    log = client.get("/admin/moderation-actions", headers=headers(admin)).json()
    assert [(row["action"], row["target_id"]) for row in log] == [("remove_wanted", post)]


def test_every_admin_hears_about_a_report_without_its_details(client, monkeypatch):
    sent = []
    monkeypatch.setattr(auth.mail, "deliver", lambda *message: sent.append(message))
    monkeypatch.setenv("EMAIL_NOTIFICATIONS", "false")  # The live setting. It must not silence reports.
    admin, seller, buyer = staff(client), register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    sent.clear()
    report = {"target_type": "listing", "target_id": item, "reason": "scam", "details": "Private words"}
    client.post("/reports", headers=headers(buyer), json=report)

    assert [message[0] for message in sent] == ["admin@wsu.edu"]
    assert "Private words" not in str(sent) and "buyer@wsu.edu" not in str(sent)
    alerts = client.get("/notifications", headers=headers(admin)).json()
    assert [(row["kind"], row["url"]) for row in alerts] == [("report", "/admin")]
    assert client.get("/notifications", headers=headers(seller)).json() == []


def test_report_emails_stop_after_ten_an_hour(client, monkeypatch):
    sent = []
    monkeypatch.setattr(auth.mail, "deliver", lambda *message: sent.append(message))
    for _ in range(12):
        auth.send_report_alert("admin@wsu.edu")
    assert len(sent) == 10


def test_admin_hears_about_an_account_deletion_that_needs_review(client):
    admin, seller, buyer = staff(client), register(client, "seller@wsu.edu"), register(client, "buyer@wsu.edu")
    item = create_listing(client, seller).json()["id"]
    client.post("/reports", headers=headers(buyer), json={"target_type": "listing", "target_id": item, "reason": "scam"})
    code = client.post("/users/me/delete-code", headers=headers(seller)).json()["debug_code"]
    client.post("/users/me/delete", headers=headers(seller), json={"code": code, "confirm": "DELETE"})
    assert len(client.get("/notifications", headers=headers(admin)).json()) == 2


def test_owner_learns_which_rule_was_broken_but_not_the_private_reason(client):
    admin, seller = staff(client), register(client, "seller@wsu.edu")
    item, post = create_listing(client, seller, title="Desk lamp").json()["id"], wanted(client, seller)
    case = {"reason": "Private words", "rule": "scam"}
    for _ in range(2):  # A repeated click must not send a second alert.
        client.post(f"/admin/listings/{item}/remove", headers=headers(admin), json=case)
    client.post(f"/admin/wanted/{post}/remove", headers=headers(admin), json=case)
    assert client.post(f"/admin/listings/{item}/remove", headers=headers(admin), json={**case, "rule": "x"}).status_code == 422

    alerts = client.get("/notifications", headers=headers(seller)).json()
    assert [row["title"] for row in alerts] == ["Your wanted post was removed", "Your listing was removed"]
    assert "Desk lamp" in alerts[1]["body"] and "scam" in alerts[1]["body"] and "support" in alerts[1]["body"]
    assert {row["url"] for row in alerts} == {"/legal#contact"} and "Private words" not in str(alerts)


def test_wanted_posts_can_be_reported_and_hold_account_deletion(client):
    admin, student, other = staff(client), register(client), register(client, "other@wsu.edu")
    post = wanted(client, student)
    report = {"target_type": "wanted", "target_id": post, "reason": "scam"}
    created = client.post("/reports", headers=headers(other), json=report)
    assert created.status_code == 201
    context = client.get(f"/admin/reports/{created.json()['id']}/context", headers=headers(admin)).json()
    assert context == {"account_id": me(client, student)["id"], "wanted_id": post, "content": "Mini fridge\n"}
    assert client.get("/notifications", headers=headers(admin)).json()[0]["body"] == "A student reported a wanted post."

    code = client.post("/users/me/delete-code", headers=headers(student)).json()["debug_code"]
    result = client.post("/users/me/delete", headers=headers(student), json={"code": code, "confirm": "DELETE"})
    assert result.json() == {"deleted": False}
    client.delete(f"/wanted/{post}", headers=headers(student))
    assert client.post("/reports", headers=headers(other), json=report).status_code == 404


def test_blocked_people_are_listed_privately_and_can_be_unblocked(client):
    student, other = register(client), register(client, "other@wsu.edu")
    other_id = me(client, other)["id"]
    client.post(f"/users/{other_id}/block", headers=headers(student))
    assert client.get("/users/me/blocked").status_code == 401
    assert client.get("/users/me/blocked", headers=headers(student)).json() == [{"id": other_id, "name": "New Coug"}]
    assert client.get("/users/me/blocked", headers=headers(other)).json() == []
    client.delete(f"/users/{other_id}/block", headers=headers(student))
    assert client.get("/users/me/blocked", headers=headers(student)).json() == []


def test_admin_clears_a_photo_or_bio_without_suspending(client):
    admin, student = staff(client), register(client)
    student_id = me(client, student)["id"]
    image = Image.black(300, 300, bands=3).copy(interpretation="srgb").pngsave_buffer()
    client.post("/users/me/avatar", headers=headers(student), files={"file": ("a.png", image, "image/png")})
    client.patch("/users/me", headers=headers(student), json={"bio": "Rude words"})

    def clear(part, token=admin, user=student_id):
        return client.post(f"/admin/members/{user}/clear/{part}", headers=headers(token), json=CASE).status_code

    assert clear("photo", student) == 403
    assert clear("name") == 422
    assert clear("photo", user=999) == 404
    assert clear("photo", user=me(client, admin)["id"]) == 403
    assert clear("photo") == 200
    assert (me(client, student)["avatar_url"], me(client, student)["bio"]) == (None, "Rude words")
    assert clear("bio") == 200
    assert clear("bio") == 404  # Nothing left to remove.
    assert me(client, student)["bio"] == ""
    assert [row["title"] for row in client.get("/notifications", headers=headers(student)).json()] == [
        "Your bio was removed", "Your profile photo was removed"]
    log = client.get("/admin/moderation-actions", headers=headers(admin)).json()
    assert [row["action"] for row in log] == ["clear_bio", "clear_photo"]
