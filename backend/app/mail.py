"""Plain-text mail transports. Credentials stay in the API process."""

import logging
import os
import smtplib
import ssl
import time
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage

import httpx

logger = logging.getLogger(__name__)


# Resend accepts 10 emails a second. Two senders stay near that, away from the threads that serve pages.
# shortcut: a hard crash loses waiting emails. Store them in the database if that ever matters.
_outbox = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail")


def provider() -> str:
    return os.getenv("EMAIL_PROVIDER", "smtp").strip().lower()


def validate_mail_config() -> None:
    if provider() == "resend":
        sender = os.getenv("RESEND_FROM", "").strip()
        if not os.getenv("RESEND_API_KEY", "").strip() or not sender:
            raise RuntimeError("Resend needs RESEND_API_KEY and RESEND_FROM")
        if "@" not in sender or sender.lower().rstrip(">").endswith("@resend.dev"):
            raise RuntimeError("RESEND_FROM must use a verified sending domain")
    elif provider() == "smtp":
        if not os.getenv("SMTP_HOST") or not os.getenv("SMTP_FROM"):
            raise RuntimeError("SMTP_HOST and SMTP_FROM are required for SMTP")
    else:
        raise RuntimeError("EMAIL_PROVIDER must be smtp or resend")


def deliver(recipient: str, subject: str, body: str) -> None:
    _outbox.submit(_send, recipient, subject, body)


def _post_to_resend(message: dict) -> httpx.Response:
    for wait in (1, 2, 3, 4, 0):
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"},
            json=message,
            timeout=10,
            follow_redirects=False,
        )
        if response.status_code == 429 and "quota_exceeded" in response.text:
            logger.error("The Resend email allowance is used up. Sign-in codes are not being sent.")
            break
        if response.status_code != 429 or not wait:
            break
        time.sleep(wait)
    return response


def _send(recipient: str, subject: str, body: str) -> None:
    """Never log recipients, codes, keys or response bodies."""
    try:
        if provider() == "resend":
            _post_to_resend({
                "from": os.environ["RESEND_FROM"],
                "to": [recipient],
                "subject": subject,
                "text": body,
            }).raise_for_status()
            return
        if provider() != "smtp":
            raise RuntimeError("Unknown email provider")
        host = os.getenv("SMTP_HOST")
        if not host:
            # Local development uses the code displayed on the sign-in screen.
            return
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = os.getenv("SMTP_FROM", "no-reply@zzuthrift.app")
        message["To"] = recipient
        message.set_content(body)
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            user, password = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
            if user and password:
                smtp.login(user, password)
            smtp.send_message(message)
    except httpx.HTTPStatusError as exc:
        logger.error("Resend rejected an email (HTTP %d)", exc.response.status_code)
    except (httpx.RequestError, OSError, smtplib.SMTPException, ValueError) as exc:
        logger.error("Email delivery failed (%s)", type(exc).__name__)
