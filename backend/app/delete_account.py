"""Process a verified deletion request after checking for legal or safety holds."""

import argparse
import secrets

from sqlalchemy.orm import Session

from .database import SessionLocal
from .models import (
    AuthSession,
    Favorite,
    Listing,
    ListingStatus,
    ModerationAction,
    Notification,
    Offer,
    OfferStatus,
    ProductEvent,
    SavedSearch,
    User,
    WantedPost,
    utcnow,
)


def anonymize(db: Session, user: User, admin: User, case: str) -> None:
    """Keep shared transaction/safety history linked to a de-identified account."""
    if not admin.is_admin or user.is_admin or admin.suspended_at:
        raise ValueError("An active administrator must process a non-admin account")
    if not case.strip():
        raise ValueError("A verified deletion case reference is required")
    if user.anonymized_at:
        return
    now = utcnow()
    user.suspended_at = now
    user.anonymized_at = now
    user.email = f"deleted-{secrets.token_hex(16)}@example.invalid"
    user.email_verified_at = None
    user.name = "Deleted account"
    user.bio = ""
    user.avatar_url = None
    user.major = None
    user.school_year = None
    user.login_code_hash = None
    user.login_code_expires = None
    user.login_code_attempts = 0
    user.notify_messages = False
    user.notify_offers = False
    user.notify_reviews = False
    user.notify_saved_searches = False
    user.notify_browser = False
    db.query(AuthSession).filter_by(user_id=user.id).delete(synchronize_session=False)
    for model in (Favorite, Notification, ProductEvent, SavedSearch, WantedPost):
        db.query(model).filter_by(user_id=user.id).delete(synchronize_session=False)
    for listing in db.query(Listing).filter_by(owner_id=user.id).all():
        listing.deleted_at = listing.deleted_at or now
        if listing.status == ListingStatus.available:
            listing.status = ListingStatus.archived
        listing.title = "Removed listing"
        listing.description = ""
        listing.pickup_area = None
        listing.brand = None
        listing.size = None
        listing.course_code = None
        listing.isbn = None
        listing.ai_meta = None
        listing.images.clear()
    db.query(Offer).filter(
        (Offer.buyer_id == user.id) | (Offer.seller_id == user.id),
        Offer.status.in_([OfferStatus.pending, OfferStatus.accepted]),
    ).update({Offer.status: OfferStatus.expired}, synchronize_session=False)
    db.add(ModerationAction(admin_id=admin.id, action="anonymize", target_id=user.id, reason=case))
    db.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("user_id", type=int)
    parser.add_argument("--admin-id", type=int, required=True)
    parser.add_argument("--case", required=True, help="Internal case reference, without personal data")
    parser.add_argument("--confirm", action="store_true", help="Confirm identity and hold review are complete")
    args = parser.parse_args()
    with SessionLocal() as db:
        user = db.get(User, args.user_id)
        admin = db.get(User, args.admin_id)
        if not user or not admin:
            raise SystemExit("Account or administrator not found")
        if not args.confirm:
            print(f"Dry run: account {user.id}; add --confirm after case review")
            return
        anonymize(db, user, admin, args.case)
        print(f"Account {user.id} de-identified. Run media cleanup and verify retained records.")


if __name__ == "__main__":
    main()
