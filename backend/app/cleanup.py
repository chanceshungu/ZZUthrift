"""Archive expired listings and remove stale uploads and rate limits. Run `python -m app.cleanup`."""

from datetime import timedelta
from time import time

from .database import SessionLocal
from .models import (
    AuthSession,
    Listing,
    ListingImage,
    ListingStatus,
    MediaAsset,
    ProductEvent,
    RateLimitCounter,
    User,
    utcnow,
)
from .storage import storage


def run():
    db = SessionLocal()
    try:
        stale = (
            db.query(MediaAsset)
            .filter(
                (
                    (MediaAsset.listing_id.is_(None) & (MediaAsset.created_at < utcnow() - timedelta(days=1)))
                    | MediaAsset.listing_id.in_(db.query(Listing.id).filter(Listing.deleted_at.is_not(None)))
                ),
                ~MediaAsset.url.in_(db.query(ListingImage.url)),
                ~MediaAsset.url.in_(db.query(User.avatar_url).filter(User.avatar_url.is_not(None))),
            )
            .all()
        )
        for asset in stale:
            storage().delete(asset.url)
            db.delete(asset)
        archived = db.query(Listing).filter(Listing.expired).update(
            {Listing.status: ListingStatus.archived}, synchronize_session=False
        )
        stale_limits = db.query(RateLimitCounter).filter(
            RateLimitCounter.last_used_at < int(time()) - 14 * 86400
        ).delete(synchronize_session=False)
        db.query(AuthSession).filter(AuthSession.expires_at < utcnow()).delete(synchronize_session=False)
        db.query(ProductEvent).filter(ProductEvent.created_at < utcnow() - timedelta(days=90)).delete(synchronize_session=False)
        db.commit()
        print(f"Archived {archived} expired listing(s)")
        print(f"Removed {len(stale)} unattached upload(s) and {stale_limits} stale rate limits")
    finally:
        db.close()


if __name__ == "__main__":
    run()
