"""Apply the retention periods in the privacy policy.

Run `python -m app.cleanup --dry-run` to preview the counts, then without the flag
to delete. The hosted app runs it daily when AUTO_CLEANUP=true.
"""

import argparse
import asyncio
import logging
from datetime import timedelta
from time import time

from sqlalchemy.orm import Session

from . import site_alerts
from .database import Base, SessionLocal
from .models import (
    AuthSession,
    Conversation,
    JobRun,
    Listing,
    ListingImage,
    ListingStatus,
    MediaAsset,
    Message,
    ProductEvent,
    RateLimitCounter,
    Report,
    ReportStatus,
    User,
    utcnow,
)
from .storage import storage

logger = logging.getLogger(__name__)

RESTORE_DAYS = 7
UNVERIFIED_DAYS = 7
EVENT_DAYS = 90
MESSAGE_DAYS = 365
REPORT_DAYS = 365
MAX_FILES_PER_RUN = 500


def _unused_assets(db: Session):
    """Uploads that no listing or profile shows."""
    return db.query(MediaAsset).filter(
        ~MediaAsset.url.in_(db.query(ListingImage.url)),
        ~MediaAsset.url.in_(db.query(User.avatar_url).filter(User.avatar_url.is_not(None))),
    )


def _remove_assets(db: Session, assets: list[MediaAsset]) -> tuple[int, int]:
    removed = failed = 0
    for asset in assets:
        asset_id = asset.id
        try:
            storage().delete(asset.url)
            db.delete(asset)
            db.commit()  # One bad file must not undo or block the others.
            removed += 1
        except Exception as exc:
            db.rollback()
            failed += 1
            logger.error("Could not delete upload %s (%s)", asset_id, type(exc).__name__)
    return removed, failed


def remove_account_media(user_id: int) -> None:
    """Erase a deleted account's photos now. The daily run retries any failure."""
    with SessionLocal() as db:
        _remove_assets(db, _unused_assets(db).filter(MediaAsset.owner_id == user_id).all())


def _unverified_accounts(db: Session):
    """Sign-ups whose email was never confirmed and that nothing refers to."""
    query = db.query(User).filter(
        User.email_verified_at.is_(None),
        User.terms_version.is_(None),
        User.anonymized_at.is_(None),
        User.is_admin.is_(False),
        User.created_at < utcnow() - timedelta(days=UNVERIFIED_DAYS),
        # Someone may be signing up again right now.
        User.login_code_expires.is_(None) | (User.login_code_expires < utcnow()),
    )
    for table in Base.metadata.sorted_tables:
        for column in table.columns:
            if any(key.column is User.__table__.c.id for key in column.foreign_keys):
                query = query.filter(~User.id.in_(db.query(column).filter(column.is_not(None))))
    return query


def _expire_records(db: Session) -> dict[str, int]:
    now = utcnow()
    expired_deletions = db.query(Listing.id).filter(Listing.deleted_at < now - timedelta(days=RESTORE_DAYS))
    old_messages = now - timedelta(days=MESSAGE_DAYS)
    # Keep the evidence, and the report itself, until an operator resolves it.
    under_review = db.query(Report.target_id).filter(
        Report.target_type == "message", Report.status != ReportStatus.resolved
    )
    return {
        "messages": db.query(Message)
        .filter(Message.created_at < old_messages, ~Message.id.in_(under_review))
        .delete(synchronize_session=False),
        "empty_conversations": db.query(Conversation)
        .filter(
            Conversation.created_at < old_messages,
            ~Conversation.id.in_(db.query(Message.conversation_id)),
        )
        .delete(synchronize_session=False),
        "reports": db.query(Report)
        .filter(
            Report.created_at < now - timedelta(days=REPORT_DAYS),
            Report.status == ReportStatus.resolved,
        )
        .delete(synchronize_session=False),
        "archived_listings": db.query(Listing).filter(Listing.expired).update(
            {Listing.status: ListingStatus.archived}, synchronize_session=False
        ),
        "deleted_listing_photos": db.query(ListingImage)
        .filter(ListingImage.listing_id.in_(expired_deletions))
        .delete(synchronize_session=False),
        "rate_limits": db.query(RateLimitCounter)
        .filter(RateLimitCounter.last_used_at < int(time()) - 14 * 86400)
        .delete(synchronize_session=False),
        "sessions": db.query(AuthSession)
        .filter(AuthSession.expires_at < now)
        .delete(synchronize_session=False),
        "usage_events": db.query(ProductEvent)
        .filter(ProductEvent.created_at < now - timedelta(days=EVENT_DAYS))
        .delete(synchronize_session=False),
        "job_history": db.query(JobRun)
        .filter(JobRun.finished_at < now - timedelta(days=EVENT_DAYS))
        .delete(synchronize_session=False),
        "unverified_accounts": _unverified_accounts(db).delete(synchronize_session=False),
    }


def run(dry_run: bool = False) -> dict[str, int]:
    with SessionLocal() as db:
        try:
            result = _expire_records(db)
            unused = _unused_assets(db).filter(
                (MediaAsset.listing_id.is_(None) & (MediaAsset.created_at < utcnow() - timedelta(days=1)))
                | MediaAsset.listing_id.in_(db.query(Listing.id).filter(Listing.deleted_at.is_not(None)))
            )
            if dry_run:
                result["uploads"] = unused.count()
                db.rollback()
                return result
            db.commit()
            assets = unused.order_by(MediaAsset.id).limit(MAX_FILES_PER_RUN).all()
            result["uploads"], result["failed_uploads"] = _remove_assets(db, assets)
        except Exception:
            db.rollback()
            if not dry_run:
                db.add(JobRun(name="cleanup", ok=False, detail={}))
                db.commit()
            raise
        db.add(JobRun(name="cleanup", ok=not result["failed_uploads"], detail=result))
        db.commit()
        logger.info("Cleanup finished: %s", result)
        return result


def _due() -> bool:
    with SessionLocal() as db:
        return not db.query(JobRun.id).filter(
            JobRun.name == "cleanup", JobRun.ok.is_(True), JobRun.finished_at > utcnow() - timedelta(days=1)
        ).first()


async def run_daily() -> None:
    """Run on the app's single instance, so it needs no separate scheduled job."""
    while True:
        try:
            if await asyncio.to_thread(_due):
                await asyncio.to_thread(run)
        except Exception:
            logger.exception("Cleanup failed")
        try:
            await asyncio.to_thread(site_alerts.daily_summary)
        except Exception:
            logger.exception("Daily summary failed")
        try:
            await asyncio.to_thread(site_alerts.report_digest)
        except Exception:
            logger.exception("Report email failed")
        await asyncio.sleep(3600)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Show the counts without deleting")
    dry_run = parser.parse_args().dry_run
    outcome = run(dry_run)
    print(f"{'Would change' if dry_run else 'Changed'}: {outcome}")
    if outcome.get("failed_uploads"):
        raise SystemExit("Some uploads could not be deleted. Check the log.")
