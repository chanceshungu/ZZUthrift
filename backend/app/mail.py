"""Email design and transports. Credentials stay in the API process."""

import logging
import os
import smtplib
import ssl
import time
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from html import escape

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


# Email apps ignore most CSS, so styles sit on each element. The <style> block only adds dark mode.
PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="format-detection" content="telephone=no">
<title>{subject}</title>
<style>
@media (max-width: 527px) {{
  .around {{ padding: 0 !important; }}
  .sheet {{ border-radius: 0 !important; }}
}}
@media (prefers-color-scheme: dark) {{
  .page {{ background: #0f0d0d !important; }}
  .sheet {{ background: #1c1918 !important; }}
  .ink {{ color: #f5f1ee !important; }}
  .gray {{ color: #b5ada8 !important; }}
  .brand {{ color: #ff8a9e !important; }}
}}
</style>
</head>
<body class="page" style="margin:0;padding:0;background:#f4f1ec">
<div style="display:none;max-height:0;overflow:hidden">{body}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ec">
<tr><td class="around" align="center" style="padding:32px 24px">
<table role="presentation" class="sheet" width="100%" cellpadding="0" cellspacing="0"
 style="max-width:480px;background:#ffffff;border-radius:20px;overflow:hidden">
<tr><td style="background:#5c0a1b"><img src="{site}/brand/email-cougar.jpg" width="480" alt=""
 style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td style="padding:32px 32px 40px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif">
<p class="brand" style="margin:0 0 8px;font-size:15px;font-weight:600;color:#a60f2d">ZZU Thrift</p>
<h1 class="ink" style="margin:0 0 12px;font-size:28px;line-height:1.2;letter-spacing:-0.5px;font-weight:700;\
color:#1f1b1a">{heading}</h1>
<p class="ink" style="margin:0;font-size:17px;line-height:1.5;color:#1f1b1a">{body}</p>
{action}
<p class="gray" style="margin:0;font-size:15px;line-height:1.5;color:#5e5753">{note}</p>
<p class="gray" style="margin:32px 0 0;font-size:13px;line-height:1.5;color:#5e5753">
Student-run and independent of Washington State University.</p>
</td></tr></table>
</td></tr></table>
</body>
</html>"""
CODE = (
    '<p class="brand" style="margin:24px 0;font-size:52px;line-height:1.1;font-weight:700;'
    'letter-spacing:6px;color:#a60f2d">{code}</p>'
)
BUTTON = (
    '<p style="margin:28px 0"><a href="{url}" style="display:inline-block;padding:14px 28px;border-radius:999px;'
    'background:#a60f2d;color:#ffffff;font-size:17px;font-weight:600;text-decoration:none">{label}</a></p>'
)


def deliver(
    recipient: str, subject: str, heading: str, body: str,
    note: str = "", code: str = "", label: str = "", path: str = "",
) -> None:
    """Send one email as a designed page and as plain text. It has a code or a button, never both."""
    site = os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")[0].strip().rstrip("/")
    url = site + path
    text = "\n\n".join(part for part in (body, code or (label and f"{label}: {url}"), note) if part)
    action = CODE.format(code=escape(code)) if code else BUTTON.format(url=escape(url), label=escape(label))
    page = PAGE.format(
        subject=escape(subject), heading=escape(heading), body=escape(body).replace("\n", "<br>"), note=escape(note), site=escape(site),
        action=action if code or label else "",
    )
    _outbox.submit(_send, recipient, subject, text, page)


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


def _send(recipient: str, subject: str, text: str, page: str) -> None:
    """Never log recipients, codes, keys or response bodies."""
    try:
        if provider() == "resend":
            _post_to_resend({
                "from": os.environ["RESEND_FROM"],
                "to": [recipient],
                "subject": subject,
                "text": text,
                "html": page,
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
        message.set_content(text)
        message.add_alternative(page, subtype="html")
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
