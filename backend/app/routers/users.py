from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Request,
    Response,
    UploadFile,
)
from sqlalchemy import func, inspect
from sqlalchemy.orm import Session, joinedload

from .. import auth, schemas, ws
from ..auth import get_current_user, get_optional_user
from ..browsing import limit_browsing
from ..cleanup import remove_account_media
from ..database import get_db
from ..delete_account import needs_review, self_delete
from ..models import (
    AuthSession,
    Block,
    ConsentRecord,
    Conversation,
    Favorite,
    Listing,
    ListingStatus,
    MediaAsset,
    Message,
    Notification,
    Offer,
    ProductEvent,
    Rating,
    Report,
    ReportStatus,
    SavedSearch,
    User,
    WantedPost,
)
from ..moderation import ensure_allowed_text, ensure_own_name
from ..photos import decode_photo, webp
from ..profile_privacy import apply_profile_privacy, hide_buyer, shown_name
from ..storage import storage
from .admin import alert_admins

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


@router.get("/users/{user_id}", response_model=schemas.UserPublic, dependencies=[Depends(limit_browsing)])
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
):
    user = db.get(User, user_id)
    if not user or user.suspended_at:
        raise HTTPException(404, "User not found")
    return _public(user, db, viewer)


@router.patch("/users/me", response_model=schemas.UserOut)
def update_me(
    data: schemas.UserUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    # Check only what changed, so an older name or bio never blocks saving something else.
    if data.name is not None and data.name.strip() and data.name.strip() != user.name:
        ensure_own_name(data.name)
        ensure_allowed_text(data.name)
        user.name = data.name.strip()
    if data.bio is not None and data.bio != user.bio:
        ensure_allowed_text(data.bio)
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
    auth.enforce_rate_limit(f"upload:{user.id}", 80, 3600, db=db)
    data = file.file.read(MAX_AVATAR_BYTES + 1)
    if len(data) > MAX_AVATAR_BYTES:
        raise HTTPException(400, "Profile photo is too large (5 MB max)")
    image = decode_photo(data, avatar=True)
    user.avatar_url = storage().save(webp(image, quality=86), ".webp")
    db.add(MediaAsset(owner_id=user.id, url=user.avatar_url))
    db.commit()
    db.refresh(user)
    # Do not delete a prior avatar without a verified per-object ownership record.
    # A legacy avatar_url could reference another user's uploaded listing image.
    return user


def _rows(query, *hidden: str) -> list[dict]:
    return [
        {column.key: getattr(row, column.key) for column in inspect(row).mapper.column_attrs
         if column.key not in hidden}
        for row in query
    ]


@router.get("/users/me/export")
def export_my_data(
    response: Response, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    """Everything this account stored or wrote, without other people's private content."""
    auth.enforce_rate_limit(f"export:{user.id}", 5, 3600, db=db)
    response.headers["Content-Disposition"] = 'attachment; filename="zzu-thrift-data.json"'
    mine = {"user_id": user.id}
    listings = db.query(Listing).filter_by(owner_id=user.id)
    return {
        "account": _rows([user], "login_code_hash", "login_code_expires", "login_code_attempts")[0],
        "consents": _rows(db.query(ConsentRecord).filter_by(**mine)),
        "sessions": _rows(db.query(AuthSession).filter_by(**mine), "refresh_token_hash", "previous_token_hash"),
        "listings": _rows(listings, "ai_meta"),
        "photos": _rows(db.query(MediaAsset).filter_by(owner_id=user.id)),
        "messages_sent": _rows(db.query(Message).filter_by(sender_id=user.id), "client_id"),
        "offers": _rows(db.query(Offer).filter((Offer.buyer_id == user.id) | (Offer.seller_id == user.id))),
        "ratings_written": _rows(db.query(Rating).filter_by(rater_id=user.id)),
        "ratings_received": _rows(db.query(Rating).filter_by(ratee_id=user.id), "rater_id"),
        "favorites": _rows(db.query(Favorite).filter_by(**mine)),
        "wanted_posts": _rows(db.query(WantedPost).filter_by(**mine)),
        "saved_searches": _rows(db.query(SavedSearch).filter_by(**mine)),
        "notifications": _rows(db.query(Notification).filter_by(**mine)),
        "blocked_users": _rows(db.query(Block).filter_by(blocker_id=user.id)),
        "reports_filed": _rows(db.query(Report).filter_by(reporter_id=user.id)),
        "usage_events": _rows(db.query(ProductEvent).filter_by(**mine)),
    }


@router.post("/users/me/delete-code")
def request_deletion_code(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth.enforce_rate_limit(f"delete-code:{user.id}", 4, 600, db=db)
    auth.enforce_rate_limit(f"delete-code-day:{user.id}", 8, 86400, db=db)
    code = auth.issue_login_code(user, "delete:")
    db.commit()
    background_tasks.add_task(auth.send_deletion_email, user.email, code)
    return {"ok": True, **({"debug_code": code} if auth.DEBUG else {})}


@router.post("/users/me/delete")
def delete_my_account(
    data: schemas.DeleteAccountIn,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth.enforce_trusted_origin(request)
    auth.enforce_rate_limit(f"delete:{user.id}", 8, 600, db=db)
    user = db.query(User).filter_by(id=user.id).populate_existing().with_for_update().one()
    if not auth.check_login_code(user, data.code, "delete:"):
        auth.count_failed_code(user, db)
        raise HTTPException(400, "That code is wrong or expired. Request a new one.")
    user.login_code_hash = None
    user.login_code_expires = None
    if user.is_admin:
        db.commit()
        raise HTTPException(409, "Remove operations access before deleting this account.")
    if needs_review(db, user):
        # Use the operators' existing queue. The request itself then holds the account until resolved.
        request_reason = "account deletion request"
        if not db.query(Report.id).filter(
            Report.reporter_id == user.id, Report.reason == request_reason,
            Report.status != ReportStatus.resolved,
        ).first():
            db.add(Report(reporter_id=user.id, target_type="user", target_id=user.id, reason=request_reason))
            alert_admins(db, background_tasks, "A student asked to delete an account that needs a review first.")
        db.commit()
        return {"deleted": False}
    sessions = [row.id for row in db.query(AuthSession.id).filter_by(user_id=user.id, revoked=False)]
    self_delete(db, user)
    for session_id in sessions:
        background_tasks.add_task(ws.manager.close_session, user.id, session_id)
    background_tasks.add_task(remove_account_media, user.id)
    auth.clear_refresh_cookie(response, request)
    return {"deleted": True}


@router.get("/users/{user_id}/ratings", response_model=list[schemas.RatingOut], dependencies=[Depends(limit_browsing)])
def user_ratings(
    user_id: int, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)
):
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
        item.rater_name = shown_name(rater, viewer) if rater else "Former Coug"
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
                body=f"A buyer left a {data.stars}-star review.",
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
        .filter(Listing.id.in_(ids), Listing.deleted_at.is_(None), Listing.owner.has(User.suspended_at.is_(None)))
        .all()
    )
    by_id = {listing.id: listing for listing in listings}
    out = []
    for lid in ids:
        listing = by_id.get(lid)
        if listing:
            item = hide_buyer(schemas.ListingOut.model_validate(listing), user)
            item.owner = _public(listing.owner, db, user)
            item.is_favorited = True
            out.append(item)
    return out
