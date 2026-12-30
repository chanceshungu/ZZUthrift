from . import schemas
from .models import Block


def blocked_between(db, first_id: int, second_id: int) -> bool:
    return (
        db.query(Block)
        .filter(
            ((Block.blocker_id == first_id) & (Block.blocked_id == second_id))
            | ((Block.blocker_id == second_id) & (Block.blocked_id == first_id))
        )
        .first()
        is not None
    )


def listing_out(listing, viewer=None) -> schemas.ListingOut:
    """A listing as this viewer may see it, including the seller's profile choices."""
    out = hide_buyer(schemas.ListingOut.model_validate(listing), viewer)
    if listing.owner:
        out.owner = apply_profile_privacy(out.owner, listing.owner, viewer)
    return out


def shown_name(user, viewer=None) -> str:
    """Visitors who aren't signed in see a first name only."""
    return user.name if viewer or user.anonymized_at else user.name.split()[0]


def hide_buyer(public_listing, viewer=None):
    """Only the seller and the buyer may see who bought an item."""
    if viewer is None or viewer.id not in (public_listing.owner_id, public_listing.sold_to_user_id):
        public_listing.sold_to_user_id = None
    return public_listing


def apply_profile_privacy(public_user, user, viewer=None):
    """Remove profile fields the current viewer is not allowed to see."""

    # Derive this badge from a completed WSU email challenge for every user card.
    public_user.verified_wsu = bool(user.email_verified_at) and user.email.lower().endswith(("@wsu.edu", ".wsu.edu"))
    public_user.name = shown_name(user, viewer)
    if user.suspended_at:
        public_user.verified_wsu = False
        public_user.avatar_url = None
        public_user.bio = ""
        public_user.major = None
        public_user.school_year = None
        return public_user

    is_owner = viewer is not None and viewer.id == user.id
    is_wsu = viewer is not None and viewer.email_verified_at and viewer.email.lower().endswith(("@wsu.edu", ".wsu.edu"))

    def visible(setting: str) -> bool:
        return is_owner or (setting != "hidden" and is_wsu)

    if not visible(user.avatar_visibility):
        public_user.avatar_url = None
    if not visible(user.bio_visibility):
        public_user.bio = ""
    if not visible(user.major_visibility):
        public_user.major = None
    if not visible(user.school_year_visibility):
        public_user.school_year = None
    return public_user
