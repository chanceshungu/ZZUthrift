"""Remove uploads that were never attached to a listing: `python -m app.cleanup`."""

from datetime import timedelta

from .database import SessionLocal
from .models import MediaAsset, utcnow
from .storage import storage


def run():
    db = SessionLocal()
    try:
        stale = (
            db.query(MediaAsset)
            .filter(
                MediaAsset.listing_id.is_(None),
                MediaAsset.created_at < utcnow() - timedelta(days=1),
            )
            .all()
        )
        for asset in stale:
            storage().delete(asset.url)
            db.delete(asset)
        db.commit()
        print(f"removed {len(stale)} unattached upload(s)")
    finally:
        db.close()


if __name__ == "__main__":
    run()
