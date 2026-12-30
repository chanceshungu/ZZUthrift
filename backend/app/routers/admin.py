"""Operations: find members, listings and wanted posts. Actions on reports live in safety.py."""

from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from .. import auth, schemas, site_alerts
from ..database import get_db
from ..models import (
    AuthSession,
    Listing,
    ListingStatus,
    ModerationAction,
    Notification,
    User,
    WantedPost,
    utcnow,
)


def require_admin(user: User = Depends(auth.get_current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Admin access required")
    return user


def require_confirmed_admin(
    admin: User = Depends(require_admin),
    grant: auth.AccessGrant = Depends(auth.get_access_grant), db: Session = Depends(get_db),
) -> User:
    """For actions that change something: a stolen sign-in alone must not be enough."""
    confirmed = db.get(AuthSession, grant.session_id).confirmed_at
    if not confirmed or confirmed < utcnow().replace(tzinfo=None) - timedelta(minutes=auth.ADMIN_CODE_MINUTES):
        raise HTTPException(428, "Enter a new code from your email to continue.")
    return admin


router = APIRouter(prefix="/admin", tags=["operations"])


@router.post("/confirm-code")
def send_admin_code(
    background_tasks: BackgroundTasks, db: Session = Depends(get_db), admin: User = Depends(require_admin)
):
    auth.enforce_rate_limit(f"admin-code:{admin.id}", 4, 600, db=db)
    auth.enforce_rate_limit(f"admin-code-day:{admin.id}", 20, 86400, db=db)
    code = auth.issue_login_code(admin, "admin:")
    db.commit()
    background_tasks.add_task(auth.send_admin_code_email, admin.email, code)
    return {"ok": True, **({"debug_code": code} if auth.DEBUG else {})}


@router.post("/confirm")
def confirm_admin(
    data: schemas.CodeIn, db: Session = Depends(get_db), admin: User = Depends(require_admin),
    grant: auth.AccessGrant = Depends(auth.get_access_grant),
):
    auth.enforce_rate_limit(f"admin-confirm:{admin.id}", 8, 600, db=db)
    admin = db.query(User).filter_by(id=admin.id).populate_existing().with_for_update().one()
    if not auth.check_login_code(admin, data.code, "admin:"):
        auth.count_failed_code(admin, db)
        raise HTTPException(400, "That code is wrong or expired. Request a new one.")
    admin.login_code_hash = None
    admin.login_code_expires = None
    db.get(AuthSession, grant.session_id).confirmed_at = utcnow()
    db.commit()
    return {"ok": True}


def alert_admins(db: Session, background_tasks: BackgroundTasks, body: str) -> None:
    """Call before committing the report, so both are saved together."""
    for admin in db.query(User).filter(User.is_admin.is_(True), User.suspended_at.is_(None)):
        db.add(Notification(user_id=admin.id, kind="report", title="New report to review", body=body, url="/admin"))
        background_tasks.add_task(auth.send_report_alert, admin.email)
    background_tasks.add_task(site_alerts.reported, body)


RULES = {
    "prohibited": "It isn't allowed on ZZU Thrift.",
    "scam": "It looks like a scam.",
    "misleading": "It looks misleading or counterfeit.",
    "harassment": "It breaks our rules on harassment.",
    "copyright": "It may use someone else's work without permission.",
    "other": "It breaks our terms of use.",
}


def tell_owner(db: Session, user_id: int, what: str, rule: str, title: str = "") -> None:
    """Say what was removed and why. The admin's own reason stays private."""
    body = f"{f'“{title}”: ' if title else ''}{RULES[rule]} Think we got it wrong? Contact support."
    db.add(Notification(
        user_id=user_id, kind="moderation", title=f"Your {what} was removed", body=body, url="/legal#contact"
    ))


class Page:
    def __init__(
        self, q: str = Query("", max_length=140), offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)
    ):
        self.q, self.offset, self.limit = q.strip(), offset, limit

    def matching(self, query, *columns):
        return query.filter(or_(*(column.icontains(self.q, autoescape=True) for column in columns))) if self.q else query

    def of(self, query, newest, *options) -> dict:
        return {
            "total": query.count(),
            "items": query.options(*options).order_by(newest.desc()).offset(self.offset).limit(self.limit).all(),
        }


@router.get("/members", response_model=schemas.AdminMembers)
def members(
    suspended: bool = False, page: Page = Depends(), db: Session = Depends(get_db), _: User = Depends(require_admin)
):
    query = page.matching(db.query(User).filter(User.anonymized_at.is_(None)), User.name, User.email)
    if suspended:
        query = query.filter(User.suspended_at.is_not(None))
    found = page.of(query, User.id)
    ids = [user.id for user in found["items"]]

    def counts(owner, *active):
        return dict(db.execute(select(owner, func.count()).where(owner.in_(ids), *active).group_by(owner)).all())

    listed = counts(Listing.owner_id, Listing.deleted_at.is_(None))
    posted = counts(WantedPost.user_id, WantedPost.active.is_(True))
    for user in found["items"]:
        user.listing_count, user.wanted_count = listed.get(user.id, 0), posted.get(user.id, 0)
    return found


@router.get("/listings", response_model=schemas.AdminListings)
def all_listings(page: Page = Depends(), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    query = db.query(Listing).join(Listing.owner).filter(Listing.deleted_at.is_(None))
    query = page.matching(query, Listing.title, Listing.description, User.name, User.email)
    found = page.of(query, Listing.id, joinedload(Listing.owner), selectinload(Listing.images))
    return {"total": found["total"], "items": [
        schemas.AdminListing(
            id=item.id, title=item.title, price=item.price, listing_type=item.listing_type, created_at=item.created_at,
            status=ListingStatus.archived if item.expired else item.status, images=[schemas.ImageOut.model_validate(image) for image in item.images[:1]],
            owner_id=item.owner_id, owner_name=item.owner.name, owner_email=item.owner.email,
        ) for item in found["items"]
    ]}


@router.get("/wanted", response_model=schemas.AdminWantedPosts)
def all_wanted(page: Page = Depends(), db: Session = Depends(get_db), _: User = Depends(require_admin)):
    query = db.query(WantedPost).join(WantedPost.user).filter(WantedPost.active.is_(True))
    query = page.matching(query, WantedPost.title, WantedPost.description, User.name, User.email)
    found = page.of(query, WantedPost.id, joinedload(WantedPost.user))
    return {"total": found["total"], "items": [
        schemas.AdminWanted(
            id=post.id, title=post.title, description=post.description, created_at=post.created_at,
            owner_id=post.user_id, owner_name=post.user.name, owner_email=post.user.email,
        ) for post in found["items"]
    ]}


@router.post("/wanted/{post_id}/remove")
def remove_wanted(
    post_id: int, data: schemas.ModerationIn, db: Session = Depends(get_db),
    admin: User = Depends(require_confirmed_admin),
):
    post = db.get(WantedPost, post_id)
    if not post or not post.active:
        raise HTTPException(404, "Wanted post not found")
    post.active = False
    tell_owner(db, post.user_id, "wanted post", data.rule, post.title)
    db.add(ModerationAction(admin_id=admin.id, action="remove_wanted", target_id=post.id, reason=data.reason))
    db.commit()
    return {"removed": True}


@router.post("/members/{user_id}/clear/{part}")
def clear_profile(
    user_id: int, part: Literal["photo", "bio"], data: schemas.ModerationIn,
    db: Session = Depends(get_db), admin: User = Depends(require_confirmed_admin),
):
    """The daily cleanup deletes the photo file once no profile uses it."""
    member = db.get(User, user_id)
    if not member:
        raise HTTPException(404, "Account not found")
    if member.is_admin or member.anonymized_at:
        raise HTTPException(403, "This account cannot be moderated here")
    if not (member.avatar_url if part == "photo" else member.bio):
        raise HTTPException(404, "There is nothing to remove")
    if part == "photo":
        member.avatar_url = None
    else:
        member.bio = ""
    tell_owner(db, member.id, "profile photo" if part == "photo" else "bio", data.rule)
    db.add(ModerationAction(admin_id=admin.id, action=f"clear_{part}", target_id=member.id, reason=data.reason))
    db.commit()
    return {"removed": True}
