"""Tell the project's own inbox what happens on the site. OPERATOR_EMAIL turns this on.

These emails never hold a sign-in code, a name or a student's address: anyone who
opened that inbox could use a code to sign in as the student.
"""

import os
from collections import Counter
from datetime import timedelta

from fastapi import HTTPException

from . import auth, mail
from .database import SessionLocal
from .models import AuthSession, JobRun, Listing, ProductEvent, Report, ReportStatus, User, utcnow

# Keep these in step with frontend/src/report-reasons.js.
REASONS = {
    "scam": "Scam, fraud or spam",
    "harassment": "Bullying or harassment",
    "threats": "Threats or violence",
    "sexual": "Nudity or sexual content",
    "self_harm": "Someone may be in danger",
    "prohibited": "Item that isn't allowed",
    "misleading": "Fake or misleading",
    "impersonation": "Pretending to be someone else",
    "copyright": "Uses someone else's work",
    "account deletion request": "Account deletion to review",
    "other": "Something else",
}
TARGETS = {"message": "Message", "listing": "Listing", "wanted": "Wanted post", "user": "Profile"}
SUMMARY_HOUR = 15  # UTC, which is 7 or 8 in the morning in Pullman.


def _send(kind: str, subject: str, heading: str, body: str, note: str) -> None:
    inbox = os.getenv("OPERATOR_EMAIL", "").strip()
    if not inbox:
        return
    try:  # Sign-in codes share the same 100 emails a day.
        auth.enforce_rate_limit(f"site-alert:{kind}", 10, 86400)
    except HTTPException:
        return
    mail.deliver(inbox, subject, heading, body, note, "", "Open Operations", "/admin")


def signed_up() -> None:
    _send(
        "sign-up", "New sign-up", "A new Coug joined", "Someone just made an account on ZZU Thrift.",
        "Open Operations to see who. After 10 in a day, the rest are only in the daily summary.",
    )


def admin_signed_in() -> None:
    _send(
        "admin", "Admin sign-in on ZZU Thrift", "An admin just signed in",
        "Someone signed in to an admin account on ZZU Thrift. If it was you, you're all set.",
        "If it wasn't you, change your WSU password, then sign in and choose Sign out everywhere in Settings.",
    )


def report_digest() -> None:
    """Send every report since the last email as one list. Called hourly, so at most one email an hour."""
    with SessionLocal() as db:
        last = db.query(JobRun).filter_by(name="reports").order_by(JobRun.id.desc()).first()
        query = db.query(Report).filter(Report.status != ReportStatus.resolved)
        # Job history is pruned. Without any, a day covers whatever arrived since the last hourly check.
        query = query.filter(
            Report.id > last.detail["last_id"] if last else Report.created_at >= utcnow() - timedelta(days=1)
        )
        reports = query.order_by(Report.id).all()
        if not reports:
            return
        counts = Counter(
            f"{TARGETS[report.target_type]}: {REASONS.get(report.reason, REASONS['other'])}" for report in reports
        )
        last_id, total = reports[-1].id, len(reports)
        admins = db.query(User.email).filter(User.is_admin.is_(True), User.suspended_at.is_(None))
        recipients = {email for (email,) in admins} | {os.getenv("OPERATOR_EMAIL", "").strip()} - {""}
        try:
            auth.enforce_rate_limit("site-alert:report", 10, 86400, db=db)
        except HTTPException:
            return  # These reports go in the next email instead.
        db.add(JobRun(name="reports", ok=True, detail={"last_id": last_id}))
        db.commit()
    lines = [f"{total} new report{'' if total == 1 else 's'} to review:"]
    lines += (f"{what}{f' ({count} reports)' if count > 1 else ''}" for what, count in counts.items())
    for recipient in recipients:
        mail.deliver(
            recipient, "New report on ZZU Thrift", "Reports need you" if total > 1 else "A report needs you", "\n".join(lines),
            "Names and notes stay on the site, so you'll need to be signed in.", "", "Review reports", "/admin",
        )


def daily_summary() -> None:
    """Send yesterday's totals once each morning. Safe to call as often as you like."""
    if not os.getenv("OPERATOR_EMAIL", "").strip():
        return
    now = utcnow().replace(tzinfo=None)  # The database returns times without a zone.
    due = now.replace(hour=SUMMARY_HOUR, minute=0, second=0, microsecond=0)
    if now < due:
        due -= timedelta(days=1)
    with SessionLocal() as db:
        last = db.query(JobRun.finished_at).filter_by(name="summary").order_by(JobRun.id.desc()).limit(1).scalar()
        if last and last >= due:
            return
        since = last or now - timedelta(days=1)

        def events(name: str) -> int:
            return db.query(ProductEvent).filter(ProductEvent.name == name, ProductEvent.created_at >= since).count()

        totals = {
            "Sign-ins": db.query(AuthSession).filter(AuthSession.created_at >= since).count(),
            "Codes requested": events("code_requested"),
            "New sign-ups": events("signed_up"),
            "New listings": db.query(Listing).filter(Listing.created_at >= since).count(),
            "Deleted accounts": db.query(User).filter(User.anonymized_at >= since).count(),
            "Reports waiting": db.query(Report).filter(Report.status != ReportStatus.resolved).count(),
        }
        db.add(JobRun(name="summary", ok=True, detail=totals, finished_at=now))
        db.commit()
    _send(
        "summary", f"Daily summary for {now:%B} {now.day}", "Your day on ZZU Thrift",
        "\n".join(f"{name}: {count}" for name, count in totals.items()),
        "Totals since the last summary.",
    )
