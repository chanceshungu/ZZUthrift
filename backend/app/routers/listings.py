import os
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import schemas
from ..auth import enforce_rate_limit, get_current_user, get_optional_user, send_notification_email
from ..browsing import limit_browsing
from ..cleanup import RESTORE_DAYS
from ..database import get_db
from ..models import (
    Block,
    Category,
    Conversation,
    Favorite,
    ItemCondition,
    Listing,
    ListingImage,
    ListingStatus,
    ListingType,
    MediaAsset,
    Message,
    ModerationAction,
    Notification,
    Offer,
    OfferStatus,
    Rating,
    SavedSearch,
    User,
    WantedPost,
    utcnow,
)
from ..moderation import ensure_allowed_text
from ..photos import decode_photo
from ..profile_privacy import apply_profile_privacy, hide_buyer
from ..search import search
from ..storage import storage

router = APIRouter(prefix="/listings", tags=["listings"])

ALLOWED_EXT = {".jpg", ".jpeg", ".png", ".webp"}
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
# Listings can be renewed after the default semester-long term.
EXPIRY_DAYS = int(os.getenv("LISTING_EXPIRY_DAYS", "120"))


def _decorate(listing: Listing, db: Session, viewer: User | None) -> schemas.ListingOut:
    return _decorate_many([listing], db, viewer)[0]


def _decorate_many(listings: list[Listing], db: Session, viewer: User | None):
    """Decorate a result page using two aggregate queries instead of two per card."""
    if not listings:
        return []
    owner_ids = {item.owner_id for item in listings}
    ratings = {
        owner_id: (avg, count)
        for owner_id, avg, count in (
            db.query(Rating.ratee_id, func.avg(Rating.stars), func.count(Rating.id))
            .filter(Rating.ratee_id.in_(owner_ids))
            .group_by(Rating.ratee_id)
            .all()
        )
    }
    completed = dict(
        db.query(Listing.owner_id, func.count(Listing.id))
        .filter(
            Listing.owner_id.in_(owner_ids),
            Listing.status.in_([ListingStatus.sold, ListingStatus.traded]),
        )
        .group_by(Listing.owner_id)
        .all()
    )
    response_rows = (
        db.query(Conversation.seller_id, Message.conversation_id, Message.sender_id, Message.created_at)
        .join(Message, Message.conversation_id == Conversation.id)
        .filter(Conversation.seller_id.in_(owner_ids))
        .order_by(Message.conversation_id, Message.created_at)
        .all()
    )
    first_buyer_message: dict[int, object] = {}
    response_seconds: dict[int, list[float]] = {owner_id: [] for owner_id in owner_ids}
    for seller_id, convo_id, sender_id, created_at in response_rows:
        if sender_id != seller_id and convo_id not in first_buyer_message:
            first_buyer_message[convo_id] = created_at
        elif sender_id == seller_id and convo_id in first_buyer_message:
            start = first_buyer_message.pop(convo_id)
            response_seconds[seller_id].append(max(0, (created_at - start).total_seconds()))

    def response_label(owner_id: int) -> str:
        values = sorted(response_seconds.get(owner_id, []))
        if not values:
            return "New seller"
        seconds = values[len(values) // 2]
        if seconds < 3600:
            return "Responds in under an hour"
        if seconds < 21600:
            return "Responds within a few hours"
        if seconds < 86400:
            return "Responds within a day"
        return "Responds in a few days"

    listing_ids = [item.id for item in listings]
    favorite_counts = dict(
        db.query(Favorite.listing_id, func.count(Favorite.id))
        .filter(Favorite.listing_id.in_(listing_ids))
        .group_by(Favorite.listing_id)
        .all()
    )
    favorite_ids: set[int] = set()
    if viewer:
        listing_ids = [item.id for item in listings]
        favorite_ids = {
            listing_id
            for (listing_id,) in db.query(Favorite.listing_id)
            .filter(Favorite.user_id == viewer.id, Favorite.listing_id.in_(listing_ids))
            .all()
        }
    result = []
    for listing in listings:
        out = hide_buyer(schemas.ListingOut.model_validate(listing), viewer)
        if listing.expired:
            out.status = ListingStatus.archived
        if listing.owner:
            pub = schemas.UserPublic.model_validate(listing.owner)
            avg, count = ratings.get(listing.owner_id, (None, 0))
            pub.rating_avg = round(avg, 1) if avg else None
            pub.rating_count = count
            pub.completed_sales = completed.get(listing.owner_id, 0)
            pub.response_time_label = response_label(listing.owner_id)
            out.owner = apply_profile_privacy(pub, listing.owner, viewer)
        out.is_favorited = listing.id in favorite_ids
        out.favorite_count = favorite_counts.get(listing.id, 0)
        result.append(out)
    return result


def close_offers(db: Session, listing: Listing) -> None:
    """Complete the named buyer's accepted offer and end every other open one."""
    offers = db.query(Offer).filter(Offer.listing_id == listing.id)
    offers.filter(
        Offer.status == OfferStatus.accepted, Offer.buyer_id == listing.sold_to_user_id
    ).update({Offer.status: OfferStatus.completed}, synchronize_session=False)
    offers.filter(Offer.status.in_([OfferStatus.pending, OfferStatus.accepted])).update(
        {Offer.status: OfferStatus.expired}, synchronize_session=False
    )


def _restorable(db: Session, user: User):
    """The owner's recent deletions, without anything a moderator removed."""
    removed = db.query(ModerationAction.target_id).filter_by(action="remove_listing")
    return db.query(Listing).filter(
        Listing.owner_id == user.id,
        Listing.deleted_at > utcnow() - timedelta(days=RESTORE_DAYS),
        ~Listing.id.in_(removed),
    )


def _notify_matches(listing: Listing, db: Session) -> list[str]:
    haystack = f"{listing.title} {listing.description}".lower()
    recipients: set[tuple[int, str]] = set()
    wanted = db.query(WantedPost).filter_by(active=True, category=listing.category).all()
    for post in wanted:
        if post.user_id != listing.owner_id and any(
            term in haystack for term in search().expand(post.title)
        ):
            recipients.add((post.user_id, "wanted_match"))
    saved = (
        db.query(SavedSearch)
        .filter((SavedSearch.category.is_(None)) | (SavedSearch.category == listing.category))
        .all()
    )
    for item in saved:
        terms_match = not item.query or any(
            term in haystack for term in search().expand(item.query)
        )
        price_match = item.max_price is None or listing.price <= item.max_price
        if item.user_id != listing.owner_id and terms_match and price_match:
            recipients.add((item.user_id, "saved_search_match"))
    notified_ids: set[int] = set()
    for user_id, kind in recipients:
        recipient = db.get(User, user_id)
        if not recipient or not recipient.notify_saved_searches:
            continue
        db.add(
            Notification(
                user_id=user_id,
                kind=kind,
                title=f"New match: {listing.title}",
                body="A new marketplace listing matches something you are looking for.",
                url=f"/listing/{listing.id}",
            )
        )
        notified_ids.add(user_id)
    users = db.query(User).filter(User.id.in_(notified_ids)).all() if notified_ids else []
    return [user.email for user in users]


def _claim_images(
    urls: list[str],
    listing: Listing,
    user: User,
    db: Session,
    existing_urls: set[str] | None = None,
):
    existing_urls = existing_urls or set()
    assets = db.query(MediaAsset).filter(MediaAsset.url.in_(urls)).all() if urls else []
    by_url = {asset.url: asset for asset in assets}
    for url in urls:
        if url in existing_urls:
            continue
        asset = by_url.get(url)
        if not asset or asset.owner_id != user.id or asset.listing_id is not None or url == user.avatar_url:
            raise HTTPException(400, "Every image must be uploaded through your ZZU Thrift account")
        asset.listing_id = listing.id


@router.get("", response_model=list[schemas.ListingOut], dependencies=[Depends(limit_browsing)])
def browse(
    q: str | None = Query(None, max_length=256),
    search_text: str | None = Query(None, alias="search", max_length=256),
    category: Category | None = None,
    listing_type: ListingType | None = Query(None, alias="type"),
    status: ListingStatus | None = ListingStatus.available,
    sort: str = Query("relevance", pattern="^(relevance|newest|price_asc|price_desc)$"),
    owner_id: int | None = None,
    condition: ItemCondition | None = None,
    max_price: float | None = Query(None, ge=0),
    course_code: str | None = None,
    brand: str | None = None,
    pickup_area: str | None = None,
    limit: int = Query(60, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
    db: Session = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
):
    query = db.query(Listing).options(joinedload(Listing.images), joinedload(Listing.owner))
    query = query.filter(Listing.deleted_at.is_(None), ~Listing.expired, Listing.owner.has(User.suspended_at.is_(None)))
    if viewer:
        blocked_ids = db.query(Block.blocked_id).filter(Block.blocker_id == viewer.id)
        blocked_by_ids = db.query(Block.blocker_id).filter(Block.blocked_id == viewer.id)
        query = query.filter(
            ~Listing.owner_id.in_(blocked_ids), ~Listing.owner_id.in_(blocked_by_ids)
        )
    if status:
        query = query.filter(Listing.status == status)
    if category:
        query = query.filter(Listing.category == category)
    if listing_type:
        query = query.filter(Listing.listing_type == listing_type)
    if owner_id:
        query = query.filter(Listing.owner_id == owner_id)
    if condition:
        query = query.filter(Listing.condition == condition)
    if max_price is not None:
        query = query.filter(Listing.price <= max_price)
    if course_code:
        query = query.filter(Listing.course_code.ilike(f"%{course_code.strip()}%"))
    if brand:
        query = query.filter(Listing.brand.ilike(f"%{brand.strip()}%"))
    if pickup_area:
        query = query.filter(Listing.pickup_area.ilike(f"%{pickup_area.strip()}%"))
    q = q or search_text
    if q:
        query = search().apply(query, q, rank=sort == "relevance")

    if sort == "price_asc":
        query = query.order_by(Listing.price.asc(), Listing.created_at.desc())
    elif sort == "price_desc":
        query = query.order_by(Listing.price.desc(), Listing.created_at.desc())
    else:
        query = query.order_by(Listing.created_at.desc())

    listings = query.order_by(Listing.id.desc()).offset(offset).limit(limit).all()
    return _decorate_many(listings, db, viewer)


@router.get("/mine", response_model=list[schemas.ListingOut])
def my_listings(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    items = (
        db.query(Listing)
        .options(joinedload(Listing.images), joinedload(Listing.owner))
        .filter(Listing.owner_id == user.id, Listing.deleted_at.is_(None))
        .order_by(Listing.updated_at.desc())
        .all()
    )
    return _decorate_many(items, db, user)


@router.get("/deleted", response_model=list[schemas.DeletedListingOut])
def deleted_listings(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return [
        schemas.DeletedListingOut(
            id=item.id, title=item.title, restore_until=item.deleted_at + timedelta(days=RESTORE_DAYS)
        )
        for item in _restorable(db, user).order_by(Listing.deleted_at.desc()).limit(100)
    ]


@router.get("/{listing_id}", response_model=schemas.ListingOut, dependencies=[Depends(limit_browsing)])
def get_listing(
    listing_id: int, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)
):
    listing = (
        db.query(Listing)
        .options(joinedload(Listing.images), joinedload(Listing.owner))
        .filter(Listing.id == listing_id, Listing.deleted_at.is_(None), Listing.owner.has(User.suspended_at.is_(None)))
        .first()
    )
    if not listing:
        raise HTTPException(404, "Listing not found")
    return _decorate(listing, db, viewer)


@router.post("", response_model=schemas.ListingOut, status_code=201)
def create_listing(
    data: schemas.ListingIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"listing:{user.id}", 30, 3600, db=db)
    ensure_allowed_text(data.title, data.description, data.brand, data.pickup_area, data.size)
    duplicate = (
        db.query(Listing)
        .filter(
            Listing.owner_id == user.id,
            func.lower(Listing.title) == data.title.strip().lower(),
            Listing.status == ListingStatus.available,
            ~Listing.expired,
            Listing.deleted_at.is_(None),
        )
        .first()
    )
    if duplicate:
        raise HTTPException(409, "You already have an active listing with this title")
    price = data.price if data.listing_type == ListingType.sell else 0.0
    listing = Listing(
        owner_id=user.id,
        title=data.title,
        description=data.description,
        category=data.category,
        listing_type=data.listing_type,
        price=price,
        expires_at=utcnow() + timedelta(days=EXPIRY_DAYS),
        condition=data.condition,
        size=data.size,
        course_code=data.course_code,
        isbn=data.isbn,
        brand=data.brand,
        pickup_area=data.pickup_area,
        negotiable=data.negotiable,
    )
    db.add(listing)
    db.flush()
    _claim_images(data.image_urls, listing, user, db)
    for i, url in enumerate(data.image_urls[:8]):
        db.add(ListingImage(listing_id=listing.id, url=url, position=i))
    match_emails = _notify_matches(listing, db)
    db.commit()
    db.refresh(listing)
    for email in match_emails:
        background_tasks.add_task(
            send_notification_email,
            email,
            f"New match: {listing.title}",
            f"“{listing.title}” was just listed. It fits your Wanted post or saved search.",
            "See the listing",
            f"/listing/{listing.id}",
        )
    return _decorate(listing, db, user)


@router.patch("/{listing_id}", response_model=schemas.ListingOut)
def update_listing(
    listing_id: int,
    data: schemas.ListingUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    listing = db.get(Listing, listing_id)
    if not listing or listing.deleted_at is not None:
        raise HTTPException(404, "Listing not found")
    if listing.owner_id != user.id:
        raise HTTPException(403, "You can only edit your own listings")
    ensure_allowed_text(data.title, data.description, data.brand, data.pickup_area, data.size)

    old_price = listing.price

    for field in (
        "title",
        "description",
        "category",
        "listing_type",
        "price",
        "status",
        "condition",
        "size",
        "course_code",
        "isbn",
        "brand",
        "pickup_area",
        "negotiable",
    ):
        val = getattr(data, field)
        if val is not None:
            setattr(listing, field, val)
    if listing.listing_type != ListingType.sell:
        listing.price = 0.0

    # Sold-to linking: when closing out a listing, the owner can name the
    # buyer, but only someone who actually messaged about this listing.
    if data.sold_to_user_id is not None:
        talked = (
            db.query(Conversation)
            .filter_by(listing_id=listing.id, buyer_id=data.sold_to_user_id)
            .first()
        )
        if not talked:
            raise HTTPException(
                400, "Buyer must be someone you have a conversation with on this listing"
            )
        listing.sold_to_user_id = data.sold_to_user_id
    if data.status == ListingStatus.available:
        # Relisting clears the buyer link and refreshes expiry.
        listing.sold_to_user_id = None
        listing.expires_at = utcnow() + timedelta(days=EXPIRY_DAYS)
    elif data.status in (ListingStatus.sold, ListingStatus.traded):
        close_offers(db, listing)
    if data.price is not None and listing.price < old_price:
        for (user_id,) in db.query(Favorite.user_id).filter_by(listing_id=listing.id).all():
            db.add(
                Notification(
                    user_id=user_id,
                    kind="price_drop",
                    title=f"Price dropped: {listing.title}",
                    body=f"The new price is ${listing.price:g}.",
                    url=f"/listing/{listing.id}",
                )
            )

    if data.image_urls is not None:
        existing_urls = {image.url for image in listing.images}
        _claim_images(data.image_urls, listing, user, db, existing_urls)
        removed_urls = existing_urls - set(data.image_urls)
        if removed_urls:
            db.query(MediaAsset).filter(
                MediaAsset.listing_id == listing.id, MediaAsset.url.in_(removed_urls)
            ).update({MediaAsset.listing_id: None}, synchronize_session=False)
        db.query(ListingImage).filter_by(listing_id=listing.id).delete()
        for i, url in enumerate(data.image_urls[:8]):
            db.add(ListingImage(listing_id=listing.id, url=url, position=i))
    db.commit()
    db.refresh(listing)
    return _decorate(listing, db, user)


@router.post("/{listing_id}/renew", response_model=schemas.ListingOut)
def renew_listing(
    listing_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    """Bring an archived (or soon-to-expire) listing back for another term."""
    listing = db.get(Listing, listing_id)
    if not listing or listing.deleted_at is not None:
        raise HTTPException(404, "Listing not found")
    if listing.owner_id != user.id:
        raise HTTPException(403, "You can only renew your own listings")
    if listing.status in (ListingStatus.sold, ListingStatus.traded):
        raise HTTPException(400, "This listing already found a home")
    listing.status = ListingStatus.available
    listing.expires_at = utcnow() + timedelta(days=EXPIRY_DAYS)
    db.commit()
    db.refresh(listing)
    return _decorate(listing, db, user)


@router.get("/{listing_id}/buyers", response_model=list[schemas.UserPublic])
def potential_buyers(
    listing_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    """People who messaged about this listing for the mark-sold picker."""
    listing = db.get(Listing, listing_id)
    if not listing:
        raise HTTPException(404, "Listing not found")
    if listing.owner_id != user.id:
        raise HTTPException(403, "Sellers only")
    convos = db.query(Conversation).filter_by(listing_id=listing_id).all()
    buyers = [db.get(User, c.buyer_id) for c in convos]
    return [
        apply_profile_privacy(schemas.UserPublic.model_validate(b), b, user)
        for b in buyers
        if b
    ]


@router.delete("/{listing_id}", status_code=204)
def delete_listing(
    listing_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    listing = db.get(Listing, listing_id)
    if not listing:
        raise HTTPException(404, "Listing not found")
    if listing.owner_id != user.id:
        raise HTTPException(403, "You can only delete your own listings")
    if listing.deleted_at is None:  # A repeated request must not extend the restore period.
        listing.deleted_at = utcnow()
        close_offers(db, listing)
        db.commit()


@router.post("/{listing_id}/restore", response_model=schemas.ListingOut)
def restore_listing(
    listing_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    listing = _restorable(db, user).filter(Listing.id == listing_id).with_for_update().first()
    if not listing:
        raise HTTPException(404, "This listing can no longer be restored")
    listing.deleted_at = None
    db.commit()
    db.refresh(listing)
    return _decorate(listing, db, user)


@router.post("/upload", response_model=schemas.UploadedImage)
def upload_image(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"upload:{user.id}", 80, 3600, db=db)
    ext = Path(file.filename or "img.jpg").suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(400, "Images only (jpg, png, webp)")
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(400, "Image too large (8 MB max)")
    image = decode_photo(data)
    store = storage()
    url = store.save_listing(image)
    try:
        db.add(MediaAsset(owner_id=user.id, url=url))
        db.commit()
    except Exception:
        store.discard(url)
        raise
    return schemas.UploadedImage(url=url)


# ---- favorites ----
@router.post("/{listing_id}/favorite")
def favorite(
    listing_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    if not db.get(Listing, listing_id):
        raise HTTPException(404, "Listing not found")
    if not db.query(Favorite).filter_by(user_id=user.id, listing_id=listing_id).first():
        db.add(Favorite(user_id=user.id, listing_id=listing_id))
        db.commit()
    return {"favorited": True}


@router.delete("/{listing_id}/favorite")
def unfavorite(
    listing_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    db.query(Favorite).filter_by(user_id=user.id, listing_id=listing_id).delete()
    db.commit()
    return {"favorited": False}
