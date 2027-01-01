"""What each email says, in the designed copy and the plain one."""

from pathlib import Path

import pytest

from app import auth, mail, site_alerts


@pytest.fixture
def sent(monkeypatch):
    messages = []

    def post(url, **options):
        messages.append(options["json"])
        return mail.httpx.Response(200, request=mail.httpx.Request("POST", url))

    monkeypatch.setattr(mail.httpx, "post", post)
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", "fake-key")
    monkeypatch.setenv("RESEND_FROM", "test@example.org")
    monkeypatch.setenv("EMAIL_NOTIFICATIONS", "true")
    monkeypatch.setenv("CORS_ORIGINS", "https://thrift.example, https://other.example")
    return messages


@pytest.mark.parametrize("send", [auth.send_code_email, auth.send_deletion_email])
def test_code_emails_show_the_code_in_both_copies_but_not_the_subject(sent, send):
    send("sam@wsu.edu", "482913")
    [message] = sent
    assert "482913" in message["text"] and ">482913<" in message["html"]
    assert "10 minutes" in message["text"] and "10 minutes" in message["html"]
    assert "482913" not in message["subject"]
    assert "<a " not in message["html"]  # Nothing to click, so a fake one is easier to spot.


def test_match_and_alert_emails_link_to_the_right_page(sent, monkeypatch):
    monkeypatch.setenv("OPERATOR_EMAIL", "project@example.org")
    monkeypatch.setattr(auth, "enforce_rate_limit", lambda *_, **__: None)
    auth.send_notification_email("sam@wsu.edu", "New match: Desk", "It fits.", "See the listing", "/listing/7")
    site_alerts.signed_up()
    for message, url in zip(sent, ("https://thrift.example/listing/7", "https://thrift.example/admin"), strict=True):
        assert url in message["text"] and f'href="{url}"' in message["html"]


def test_the_photo_comes_from_the_site_and_is_shipped_with_it(sent):
    auth.send_code_email("sam@wsu.edu", "482913")
    assert 'src="https://thrift.example/brand/email-cougar.jpg"' in sent[0]["html"]
    assert (Path(__file__).parents[2] / "frontend/public/brand/email-cougar.jpg").is_file()


def test_a_listing_title_cannot_add_its_own_code_to_an_email(sent):
    title = 'New match: <a href="https://bad.example">Free</a>'
    auth.send_notification_email("sam@wsu.edu", title, title, "See the listing", "/listing/7")
    assert 'href="https://bad.example"' not in sent[0]["html"]
    assert "&lt;a href=" in sent[0]["html"]


def test_smtp_sends_both_copies(monkeypatch):
    sent = []

    class Server:
        def __init__(self, *_args, **_options): pass
        def __enter__(self): return self
        def __exit__(self, *_args): pass
        def starttls(self, **_options): pass
        def send_message(self, message): sent.append(message)

    monkeypatch.setattr(mail.smtplib, "SMTP", Server)
    monkeypatch.setenv("SMTP_HOST", "mail.example.org")
    monkeypatch.delenv("SMTP_USER", raising=False)
    auth.send_code_email("sam@wsu.edu", "482913")
    [message] = sent
    assert "482913" in message.get_body(("plain",)).get_content()
    assert "482913" in message.get_body(("html",)).get_content()
