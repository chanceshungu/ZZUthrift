from io import BytesIO
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import schemas
from ..auth import get_current_user, get_optional_user
from ..database import get_db
from ..models import (
    Conversation,
    Favorite,
    Listing,
    ListingStatus,
    Message,
    Notification,
    ProductEvent,
    Rating,
    User,
)
from ..profile_privacy import apply_profile_privacy
from ..storage import storage

router = APIRouter(tags=["users"])

ALLOWED_AVATAR_EXT = {".jpg", ".jpeg", ".png", ".webp"}
MAX_AVATAR_BYTES = 5 * 1024 * 1024
SCHOOL_YEARS = {
    "First year",
    "Sophomore",
    "Junior",
    "Senior",
    "Graduate student",
    "Professional student",
}


def _public(user: User, db: Session, viewer: User | None = None) -> schemas.UserPublic:
    pub = schemas.UserPublic.model_validate(user)
    avg, count = (
        db.query(func.avg(Rating.stars), func.count(Rating.id))
        .filter(Rating.ratee_id == user.id)
        .one()
    )
    pub.rating_avg = round(avg, 1) if avg else None
    pub.rating_count = count
    pub.verified_wsu = bool(user.email_verified_at) and user.email.lower().endswith("@wsu.edu")
    pub.completed_sales = (
        db.query(func.count(Listing.id))
        .filter(Listing.owner_id == user.id, Listing.status.in_([ListingStatus.sold, ListingStatus.traded]))
        .scalar()
        or 0
    )
    has_reply = (
        db.query(Message.id)
        .join(Conversation, Conversation.id == Message.conversation_id)
        .filter(Conversation.seller_id == user.id, Message.sender_id == user.id)
        .first()
    )
    pub.response_time_label = "Active responder" if has_reply else "New seller"
    return apply_profile_privacy(pub, user, viewer)


@router.get("/users/{user_id}", response_model=schemas.UserPublic)
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    return _public(user, db, viewer)


@router.patch("/users/me", response_model=schemas.UserOut)
def update_me(
    data: schemas.UserUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    if data.name is not None and data.name.strip():
        user.name = data.name.strip()
    if data.bio is not None:
        user.bio = data.bio
    if data.avatar_url is not None:
        # A profile edit may remove an avatar, but cannot claim someone else's upload.
        # New photos must come through the authenticated upload endpoint.
        if data.avatar_url != "":
            raise HTTPException(400, "Upload profile photos through /users/me/avatar")
        user.avatar_url = None
    if data.major is not None:
        user.major = data.major.strip() or None
    if data.school_year is not None:
        school_year = data.school_year.strip()
        if school_year and school_year not in SCHOOL_YEARS:
            raise HTTPException(400, "Choose a valid school year")
        user.school_year = school_year or None
    for field in (
        "avatar_visibility",
        "bio_visibility",
        "major_visibility",
        "school_year_visibility",
        "notify_messages",
        "notify_offers",
        "notify_reviews",
        "notify_saved_searches",
        "notify_browser",
    ):
        value = getattr(data, field)
        if value is not None:
            setattr(user, field, value)
    db.commit()
    db.refresh(user)
    return user


@router.post("/users/me/avatar", response_model=schemas.UserOut)
def upload_avatar(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    ext = Path(file.filename or "profile.jpg").suffix.lower()
    if ext not in ALLOWED_AVATAR_EXT:
        raise HTTPException(400, "Profile photos must be jpg, png, or webp")
    data = file.file.read(MAX_AVATAR_BYTES + 1)
    if len(data) > MAX_AVATAR_BYTES:
        raise HTTPException(400, "Profile photo is too large (5 MB max)")
    try:
        with Image.open(BytesIO(data)) as source:
            source.verify()
        with Image.open(BytesIO(data)) as source:
            if source.width * source.height > 25_000_000:
                raise HTTPException(400, "Profile photo dimensions are too large")
            image = ImageOps.fit(source.convert("RGB"), (800, 800), method=Image.Resampling.LANCZOS)
            output = BytesIO()
            image.save(output, format="WEBP", quality=86, method=4)
    except (UnidentifiedImageError, OSError, SyntaxError):
        raise HTTPException(400, "The uploaded file is not a valid image") from None

    user.avatar_url = storage().save(output.getvalue(), ".webp")
    db.commit()
    db.refresh(user)
    # Do not delete a prior avatar without a verified per-object ownership record.
    # A legacy avatar_url could reference another user's uploaded listing image.
    return user


@router.get("/users/{user_id}/ratings", response_model=list[schemas.RatingOut])
def user_ratings(user_id: int, db: Session = Depends(get_db)):
    ratings = (
        db.query(Rating)
        .filter(Rating.ratee_id == user_id)
        .order_by(Rating.created_at.desc())
        .limit(50)
        .all()
    )
    out = []
    for r in ratings:
        item = schemas.RatingOut.model_validate(r)
        rater = db.get(User, r.rater_id)
        item.rater_name = rater.name if rater else "Former Coug"
        out.append(item)
    return out


@router.post("/users/{user_id}/ratings", response_model=schemas.RatingOut, status_code=201)
def rate_user(
    user_id: int,
    data: schemas.RatingIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if user_id == user.id:
        raise HTTPException(400, "You can't rate yourself")
    listing = db.get(Listing, data.listing_id)
    if not listing or listing.owner_id != user_id:
        raise HTTPException(400, "Rating must reference one of this user's listings")
    if listing.status not in {ListingStatus.sold, ListingStatus.traded}:
        raise HTTPException(403, "Reviews open after the seller completes the exchange")
    if listing.sold_to_user_id != user.id:
        raise HTTPException(403, "Only the confirmed buyer can review this transaction")
    if db.query(Rating).filter_by(rater_id=user.id, listing_id=listing.id).first():
        raise HTTPException(409, "You already rated this listing")

    rating = Rating(
        ratee_id=user_id,
        rater_id=user.id,
        listing_id=data.listing_id,
        stars=data.stars,
        communication=data.communication,
        accuracy=data.accuracy,
        reliability=data.reliability,
        comment=data.comment,
    )
    db.add(rating)
    if db.get(User, user_id).notify_reviews:
        db.add(
            Notification(
                user_id=user_id,
                kind="review",
                title="You received a new review",
                body=f"{user.name} left a {data.stars}-star review.",
                url=f"/profile/{user_id}",
            )
        )
    db.add(
        ProductEvent(
            user_id=user.id,
            name="rating",
            properties={"listing_id": str(data.listing_id)},
        )
    )
    db.commit()
    db.refresh(rating)
    out = schemas.RatingOut.model_validate(rating)
    out.rater_name = user.name
    return out


@router.get("/favorites", response_model=list[schemas.ListingOut])
def my_favorites(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    favs = db.query(Favorite).filter_by(user_id=user.id).order_by(Favorite.created_at.desc()).all()
    ids = [f.listing_id for f in favs]
    if not ids:
        return []
    listings = (
        db.query(Listing)
        .options(joinedload(Listing.images), joinedload(Listing.owner))
        .filter(Listing.id.in_(ids))
        .all()
    )
    by_id = {listing.id: listing for listing in listings}
    out = []
    for lid in ids:
        listing = by_id.get(lid)
        if listing:
            item = schemas.ListingOut.model_validate(listing)
            item.owner = _public(listing.owner, db, user)
            item.is_favorited = True
            out.append(item)
    return out
