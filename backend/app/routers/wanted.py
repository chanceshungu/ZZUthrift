"""Wanted board for reverse listings.

"Looking for a Chem 105 textbook" posts that match live listings using the
same Searcher the browse page uses (synonym expansion included, so a wanted
post for "couch" matches a "futon" listing). Matches are computed on read.
no notification queue to maintain, and when the semantic engine lands, this
board upgrades automatically because it calls the same search() factory.
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import schemas
from ..auth import enforce_rate_limit, get_current_user, get_optional_user
from ..browsing import limit_browsing
from ..database import get_db
from ..models import Listing, ListingStatus, Rating, User, WantedPost
from ..moderation import ensure_allowed_text
from ..profile_privacy import apply_profile_privacy, listing_out
from ..search import search

router = APIRouter(prefix="/wanted", tags=["wanted"])

MAX_MATCHES = 6


def _matches(post: WantedPost, db: Session) -> list[Listing]:
    q = (
        db.query(Listing)
        .options(joinedload(Listing.images), joinedload(Listing.owner))
        .filter(
            Listing.status == ListingStatus.available,
            ~Listing.expired,
            Listing.deleted_at.is_(None),
            Listing.owner.has(User.suspended_at.is_(None)),
            Listing.owner_id != post.user_id,
        )
    )
    q = search().apply(q, post.title)
    return q.order_by(Listing.created_at.desc()).limit(MAX_MATCHES).all()


def _out(
    post: WantedPost, db: Session, with_matches: bool, viewer: User | None = None
) -> schemas.WantedOut:
    out = schemas.WantedOut.model_validate(post)
    if post.user:
        pub = schemas.UserPublic.model_validate(post.user)
        avg, count = (
            db.query(func.avg(Rating.stars), func.count(Rating.id))
            .filter(Rating.ratee_id == post.user_id)
            .one()
        )
        pub.rating_avg = round(avg, 1) if avg else None
        pub.rating_count = count
        out.user = apply_profile_privacy(pub, post.user, viewer)
    found = _matches(post, db)
    out.match_count = len(found)
    if with_matches:
        out.matches = [listing_out(listing, viewer) for listing in found]
    return out


@router.get("", response_model=list[schemas.WantedOut], dependencies=[Depends(limit_browsing)])
def board(
    mine: bool = False,
    db: Session = Depends(get_db),
    viewer: User | None = Depends(get_optional_user),
):
    q = (
        db.query(WantedPost)
        .options(joinedload(WantedPost.user))
        .filter(WantedPost.active.is_(True), WantedPost.user.has(User.suspended_at.is_(None)))
    )
    if mine:
        if not viewer:
            raise HTTPException(401, "Sign in to see your wanted posts")
        q = q.filter(WantedPost.user_id == viewer.id)
    posts = q.order_by(WantedPost.created_at.desc()).limit(100).all()
    # Full match lists only for your own posts; counts for everyone.
    return [
        _out(p, db, with_matches=bool(viewer and p.user_id == viewer.id), viewer=viewer)
        for p in posts
    ]


@router.get("/{post_id}", response_model=schemas.WantedOut, dependencies=[Depends(limit_browsing)])
def get_post(
    post_id: int, db: Session = Depends(get_db), viewer: User | None = Depends(get_optional_user)
):
    post = (
        db.query(WantedPost)
        .options(joinedload(WantedPost.user))
        .filter(
            WantedPost.id == post_id, WantedPost.active.is_(True), WantedPost.user.has(User.suspended_at.is_(None))
        )
        .first()
    )
    if not post:
        raise HTTPException(404, "Wanted post not found")
    return _out(post, db, with_matches=True, viewer=viewer)


@router.post("", response_model=schemas.WantedOut, status_code=201)
def create_post(
    data: schemas.WantedIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    enforce_rate_limit(f"wanted:{user.id}", 20, 3600, db=db)
    ensure_allowed_text(data.title, data.description)
    post = WantedPost(
        user_id=user.id, title=data.title, description=data.description, category=data.category
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    return _out(post, db, with_matches=True, viewer=user)


@router.delete("/{post_id}", status_code=204)
def close_post(post_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    post = db.get(WantedPost, post_id)
    if not post:
        raise HTTPException(404, "Wanted post not found")
    if post.user_id != user.id:
        raise HTTPException(403, "You can only close your own wanted posts")
    post.active = False
    db.commit()
