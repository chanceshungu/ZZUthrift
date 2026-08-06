from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import schemas
from ..auth import get_current_user
from ..database import get_db
from ..models import Conversation, Favorite, Listing, ListingStatus, Message, ProductEvent, Rating, User

router = APIRouter(tags=["users"])


def _public(user: User, db: Session) -> schemas.UserPublic:
    pub = schemas.UserPublic.model_validate(user)
    avg, count = (
        db.query(func.avg(Rating.stars), func.count(Rating.id))
        .filter(Rating.ratee_id == user.id)
        .one()
    )
    pub.rating_avg = round(avg, 1) if avg else None
    pub.rating_count = count
    pub.verified_wsu = user.email.lower().endswith("@wsu.edu")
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
    return pub


@router.get("/users/{user_id}", response_model=schemas.UserPublic)
def get_user(user_id: int, db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    return _public(user, db)


@router.patch("/users/me", response_model=schemas.UserOut)
def update_me(
    data: schemas.UserUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    if data.name is not None and data.name.strip():
        user.name = data.name.strip()
    if data.bio is not None:
        user.bio = data.bio
    if data.avatar_url is not None:
        user.avatar_url = data.avatar_url
    db.commit()
    db.refresh(user)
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
    # If the seller confirmed a buyer, only that buyer may rate — the
    # strongest anti-brigading signal we have. Otherwise fall back to
    # "you must have actually messaged about it".
    if listing.sold_to_user_id is not None:
        if listing.sold_to_user_id != user.id:
            raise HTTPException(403, "Only the confirmed buyer can rate this transaction")
    else:
        talked = db.query(Conversation).filter_by(listing_id=listing.id, buyer_id=user.id).first()
        if not talked:
            raise HTTPException(403, "Message the seller about this listing before rating them")
    if db.query(Rating).filter_by(rater_id=user.id, listing_id=listing.id).first():
        raise HTTPException(409, "You already rated this listing")

    rating = Rating(
        ratee_id=user_id,
        rater_id=user.id,
        listing_id=data.listing_id,
        stars=data.stars,
        comment=data.comment,
    )
    db.add(rating)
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
            item.owner = _public(listing.owner, db)
            item.is_favorited = True
            out.append(item)
    return out
