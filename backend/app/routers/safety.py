from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import errors, schemas, ws
from ..auth import ENVIRONMENT, client_ip, enforce_rate_limit, get_current_user, get_optional_user
from ..database import get_db
from ..models import (
    AuthSession,
    Block,
    Conversation,
    JobRun,
    Listing,
    ListingStatus,
    ListingType,
    Message,
    ModerationAction,
    Notification,
    Offer,
    OfferStatus,
    ProductEvent,
    Report,
    ReportStatus,
    SavedSearch,
    User,
    WantedPost,
    utcnow,
)
from ..moderation import ensure_allowed_text
from ..profile_privacy import blocked_between
from .admin import alert_admins, tell_owner
from .listings import close_offers

router = APIRouter(tags=["trust and activity"])
OFFER_EXPIRY_HOURS = 48


def _expire_offers(db: Session, user_id: int | None = None):
    """Expire pending offers with conditional updates safe across requests."""
    scope = db.query(Offer).filter(Offer.status == OfferStatus.pending)
    if user_id is not None:
        scope = scope.filter((Offer.buyer_id == user_id) | (Offer.seller_id == user_id))

    # Existing legacy rows may lack an expiry. Initialize once in SQL so a
    # competing request cannot overwrite an expiry set by another request.
    missing_expiry = scope.filter(Offer.expires_at.is_(None)).update(
        {Offer.expires_at: utcnow() + timedelta(hours=OFFER_EXPIRY_HOURS)},
        synchronize_session=False,
    )
    expired = (
        scope.filter(
            Offer.expires_at.isnot(None),
            Offer.expires_at < utcnow(),
        )
        .update({Offer.status: OfferStatus.expired}, synchronize_session=False)
    )
    if missing_expiry or expired:
        db.commit()


def _require_admin(user: User):
    if not user.is_admin:
        raise HTTPException(403, "Admin access required")


@router.post("/reports", response_model=schemas.ReportOut, status_code=201)
def create_report(
    data: schemas.ReportIn,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"report:{user.id}", 10, 3600, db=db)
    models = {"listing": Listing, "user": User, "message": Message, "wanted": WantedPost}
    target = db.get(models[data.target_type], data.target_id)
    if not target or (data.target_type == "wanted" and not target.active):
        raise HTTPException(404, "Reported item not found")
    if data.target_type == "message":
        conversation = db.get(Conversation, target.conversation_id)
        if not conversation or user.id not in (conversation.buyer_id, conversation.seller_id):
            raise HTTPException(404, "Reported item not found")
    report = Report(reporter_id=user.id, **data.model_dump())
    db.add(report)
    alert_admins(db, background_tasks, f"A student reported a {'wanted post' if data.target_type == 'wanted' else data.target_type}.")
    db.commit()
    db.refresh(report)
    return report


@router.get("/admin/reports", response_model=list[schemas.ReportOut])
def reports(
    status: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_admin(user)
    query = db.query(Report)
    if status:
        query = query.filter(Report.status == status)
    return query.order_by(Report.created_at.desc()).limit(200).all()


@router.get("/admin/reports/{report_id}/context")
def report_context(report_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _require_admin(user)
    report = db.get(Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found")
    if report.target_type == "message":
        message = db.get(Message, report.target_id)
        if message:
            return {"account_id": message.sender_id, "content": message.body}
    elif report.target_type == "listing":
        listing = db.get(Listing, report.target_id)
        if listing:
            return {"account_id": listing.owner_id, "listing_id": listing.id, "content": f"{listing.title}\n{listing.description}"}
    elif report.target_type == "wanted":
        post = db.get(WantedPost, report.target_id)
        if post:
            return {"account_id": post.user_id, "wanted_id": post.id, "content": f"{post.title}\n{post.description}"}
    elif report.target_type == "user":
        account = db.get(User, report.target_id)
        if account:
            return {"account_id": account.id, "content": f"{account.name}\n{account.bio}"}
    raise HTTPException(404, "Reported content is unavailable")


@router.get("/admin/moderation-actions", response_model=list[schemas.ModerationActionOut])
def moderation_actions(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _require_admin(user)
    return db.query(ModerationAction).order_by(ModerationAction.id.desc()).limit(100).all()


@router.patch("/admin/reports/{report_id}", response_model=schemas.ReportOut)
def update_report(
    report_id: int,
    data: schemas.ReportUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_admin(user)
    report = db.get(Report, report_id)
    if not report:
        raise HTTPException(404, "Report not found")
    report.status = data.status
    db.commit()
    db.refresh(report)
    return report


@router.post("/admin/listings/{listing_id}/remove")
def remove_listing(
    listing_id: int, data: schemas.ModerationIn,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    _require_admin(user)
    listing = db.get(Listing, listing_id)
    if not listing:
        raise HTTPException(404, "Listing not found")
    if listing.deleted_at is None:
        listing.deleted_at = utcnow()
        tell_owner(db, listing.owner_id, "listing", data.rule, listing.title)
    if listing.status == ListingStatus.available:
        listing.status = ListingStatus.archived
    # Unpublish photos from conversation previews as well as the public catalog.
    # Owned media is subsequently removed by the cleanup job.
    listing.images.clear()
    close_offers(db, listing)
    db.add(ModerationAction(admin_id=user.id, action="remove_listing", target_id=listing.id, reason=data.reason))
    db.commit()
    return {"removed": True}


@router.post("/admin/users/{user_id}/{action}")
def moderate_user(
    user_id: int, action: str, data: schemas.ModerationIn, background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    _require_admin(user)
    target = db.query(User).filter(User.id == user_id).with_for_update().first()
    if not target:
        raise HTTPException(404, "Account not found")
    if target.is_admin or target.anonymized_at:
        raise HTTPException(403, "This account cannot be moderated here")
    if action not in {"suspend", "restore"}:
        raise HTTPException(400, "Unknown account action")
    if action == "restore":
        target.suspended_at = None
        target.login_code_hash = None
        target.login_code_expires = None
    else:
        target.suspended_at = target.suspended_at or utcnow()
        target.login_code_hash = None
        target.login_code_expires = None
        db.flush()
        sessions = db.query(AuthSession).filter_by(user_id=target.id, revoked=False).all()
        for session in sessions:
            session.revoked = True
            background_tasks.add_task(ws.manager.close_session, target.id, session.id)
        db.query(Listing).filter_by(owner_id=target.id, status=ListingStatus.available).update(
            {Listing.status: ListingStatus.archived}, synchronize_session=False,
        )
        db.query(WantedPost).filter_by(user_id=target.id).update(
            {WantedPost.active: False}, synchronize_session=False,
        )
        db.query(Offer).filter(
            (Offer.buyer_id == target.id) | (Offer.seller_id == target.id),
            Offer.status.in_([OfferStatus.pending, OfferStatus.accepted]),
        ).update({Offer.status: OfferStatus.expired}, synchronize_session=False)
    db.add(ModerationAction(admin_id=user.id, action=action, target_id=target.id, reason=data.reason))
    db.commit()
    return {"suspended": target.suspended_at is not None}


@router.get("/admin/status")
def operations_status(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Say which system this is and whether the daily jobs still work."""
    _require_admin(user)

    def last_success(name: str):
        run = db.query(JobRun).filter_by(name=name, ok=True).order_by(JobRun.id.desc()).first()
        return run.finished_at if run else None

    cutoff = (utcnow() - timedelta(hours=36)).replace(tzinfo=None)
    last_cleanup, last_backup = last_success("cleanup"), last_success("backup")
    return {
        "environment": ENVIRONMENT,
        "open_reports": db.query(Report).filter(Report.status != ReportStatus.resolved).count(),
        "last_cleanup": last_cleanup,
        "cleanup_overdue": not last_cleanup or last_cleanup < cutoff,
        "last_backup": last_backup,
        # Only the live site has a backup job.
        "backup_overdue": ENVIRONMENT == "production" and (not last_backup or last_backup < cutoff),
    }


@router.get("/admin/events/summary")
def event_summary(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _require_admin(user)
    rows = (
        db.query(ProductEvent.name, func.count(ProductEvent.id)).group_by(ProductEvent.name).all()
    )
    return {name: count for name, count in rows}


@router.post("/users/{user_id}/block", status_code=201)
def block_user(user_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if user_id == user.id:
        raise HTTPException(400, "You cannot block yourself")
    if not db.get(User, user_id):
        raise HTTPException(404, "User not found")
    if not db.query(Block).filter_by(blocker_id=user.id, blocked_id=user_id).first():
        db.add(Block(blocker_id=user.id, blocked_id=user_id))
        db.query(Offer).filter(
            ((Offer.buyer_id == user.id) & (Offer.seller_id == user_id))
            | ((Offer.buyer_id == user_id) & (Offer.seller_id == user.id)),
            Offer.status.in_([OfferStatus.pending, OfferStatus.accepted]),
        ).update({Offer.status: OfferStatus.expired}, synchronize_session=False)
        db.commit()
    return {"blocked": True}


@router.get("/users/me/blocked", response_model=list[schemas.BlockedUser])
def blocked_users(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return db.query(User).join(Block, Block.blocked_id == User.id).filter(Block.blocker_id == user.id).order_by(User.name).all()


@router.delete("/users/{user_id}/block")
def unblock_user(
    user_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    db.query(Block).filter_by(blocker_id=user.id, blocked_id=user_id).delete()
    db.commit()
    return {"blocked": False}


@router.get("/saved-searches", response_model=list[schemas.SavedSearchOut])
def saved_searches(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return (
        db.query(SavedSearch)
        .filter_by(user_id=user.id)
        .order_by(SavedSearch.created_at.desc())
        .all()
    )


@router.post("/saved-searches", response_model=schemas.SavedSearchOut, status_code=201)
def save_search(
    data: schemas.SavedSearchIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if db.query(SavedSearch).filter_by(user_id=user.id).count() >= 50:
        raise HTTPException(409, "You can keep up to 50 saved searches. Delete one first.")
    item = SavedSearch(user_id=user.id, **data.model_dump())
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@router.delete("/saved-searches/{search_id}", status_code=204)
def delete_search(
    search_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    item = db.get(SavedSearch, search_id)
    if not item or item.user_id != user.id:
        raise HTTPException(404, "Saved search not found")
    db.delete(item)
    db.commit()


@router.get("/notifications", response_model=list[schemas.NotificationOut])
def notifications(
    unread_only: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    query = db.query(Notification).filter_by(user_id=user.id)
    if unread_only:
        query = query.filter(Notification.read.is_(False))
    return query.order_by(Notification.created_at.desc()).limit(100).all()


@router.post("/notifications/{notification_id}/read")
def read_notification(
    notification_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    item = db.get(Notification, notification_id)
    if not item or item.user_id != user.id:
        raise HTTPException(404, "Notification not found")
    item.read = True
    db.commit()
    return {"read": True}


@router.post("/notifications/read-all")
def read_all_notifications(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    db.query(Notification).filter_by(user_id=user.id, read=False).update(
        {Notification.read: True}, synchronize_session=False
    )
    db.commit()
    return {"read": True}


@router.post("/offers", response_model=schemas.OfferOut, status_code=201)
def make_offer(
    data: schemas.OfferIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"offer:{user.id}", 10, 3600, db=db)
    ensure_allowed_text(data.message)
    # Lock the listing so two quick taps cannot both pass the duplicate check below.
    listing = db.query(Listing).filter_by(id=data.listing_id).with_for_update().first()
    if not listing or listing.deleted_at is not None:
        raise HTTPException(404, "Listing not found")
    if listing.status != ListingStatus.available or listing.expired:
        raise HTTPException(400, "This listing is no longer available")
    if listing.owner_id == user.id:
        raise HTTPException(400, "You cannot make an offer on your own listing")
    if db.get(User, listing.owner_id).suspended_at:
        raise HTTPException(403, "This account is unavailable")
    if blocked_between(db, user.id, listing.owner_id):
        raise HTTPException(403, "You cannot interact with this seller")
    if db.query(Offer.id).filter(
        Offer.listing_id == listing.id, Offer.buyer_id == user.id,
        Offer.status == OfferStatus.pending,
        Offer.expires_at.is_(None) | (Offer.expires_at > utcnow()),
    ).first():
        raise HTTPException(409, "You already have an open offer on this listing. See it in Activity.")
    offer = Offer(
        listing_id=listing.id,
        buyer_id=user.id,
        seller_id=listing.owner_id,
        amount=data.amount,
        message=data.message,
        last_offered_by="buyer",
        expires_at=utcnow() + timedelta(hours=OFFER_EXPIRY_HOURS),
    )
    db.add(offer)
    db.flush()
    seller = db.get(User, listing.owner_id)
    if seller.notify_offers:
        db.add(
            Notification(
                user_id=listing.owner_id,
                kind="offer",
                title=f"New offer on {listing.title}",
                body=data.message or "A buyer sent you an offer.",
                url=f"/listing/{listing.id}",
            )
        )
    db.commit()
    db.refresh(offer)
    return offer


@router.get("/offers", response_model=list[schemas.OfferOut])
def my_offers(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _expire_offers(db, user.id)
    return (
        db.query(Offer)
        .options(
            joinedload(Offer.listing).selectinload(Listing.images), joinedload(Offer.buyer), joinedload(Offer.seller)
        )
        .filter((Offer.buyer_id == user.id) | (Offer.seller_id == user.id))
        .order_by(Offer.created_at.desc())
        .limit(100)
        .all()
    )


@router.post("/offers/{offer_id}/{action}", response_model=schemas.OfferOut)
def update_offer(
    offer_id: int,
    action: str,
    data: schemas.CounterOfferIn | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _expire_offers(db, user.id)
    offer = db.get(Offer, offer_id)
    if not offer or user.id not in (offer.buyer_id, offer.seller_id):
        raise HTTPException(404, "Offer not found")
    if action not in {"accept", "decline", "withdraw", "counter", "confirm"}:
        raise HTTPException(400, "Unknown offer action")
    other_id = offer.seller_id if offer.buyer_id == user.id else offer.buyer_id
    if db.get(User, other_id).suspended_at:
        raise HTTPException(403, "This account is unavailable")
    if blocked_between(db, user.id, other_id):
        raise HTTPException(403, "You cannot interact with this person")
    if action == "counter" and data:
        ensure_allowed_text(data.message)

    last_offerer_id = offer.buyer_id if offer.last_offered_by == "buyer" else offer.seller_id
    receiving_user_id = offer.seller_id if last_offerer_id == offer.buyer_id else offer.buyer_id

    if action == "confirm":
        if offer.status == OfferStatus.completed:
            return offer  # A repeated confirmation must not create another transaction event.
        if offer.status != OfferStatus.accepted:
            raise HTTPException(400, "Only accepted offers can be completed")

        confirmation_column = (
            Offer.buyer_confirmed if user.id == offer.buyer_id else Offer.seller_confirmed
        )
        already_confirmed = (
            offer.buyer_confirmed if user.id == offer.buyer_id else offer.seller_confirmed
        )
        if not already_confirmed:
            confirmed = (
                db.query(Offer)
                .filter(
                    Offer.id == offer_id,
                    Offer.status == OfferStatus.accepted,
                    confirmation_column.is_(False),
                )
                .update({confirmation_column: True}, synchronize_session=False)
            )
            if confirmed != 1:
                db.rollback()
                raise HTTPException(409, "Offer changed. Refresh and try again.")

        db.refresh(offer)
        if offer.buyer_confirmed and offer.seller_confirmed:
            completed = (
                db.query(Offer)
                .filter(
                    Offer.id == offer_id,
                    Offer.status == OfferStatus.accepted,
                    Offer.buyer_confirmed.is_(True),
                    Offer.seller_confirmed.is_(True),
                )
                .update({Offer.status: OfferStatus.completed}, synchronize_session=False)
            )
            if completed == 1:
                listing = db.get(Listing, offer.listing_id)
                if not listing:
                    db.rollback()
                    raise HTTPException(409, "Listing is no longer available")
                listing_status = (
                    ListingStatus.traded
                    if listing.listing_type == ListingType.trade
                    else ListingStatus.sold
                )
                reserved = (
                    db.query(Listing)
                    .filter(
                        Listing.id == listing.id,
                        Listing.status == ListingStatus.available,
                        Listing.deleted_at.is_(None),
                    )
                    .update(
                        {
                            Listing.status: listing_status,
                            Listing.sold_to_user_id: offer.buyer_id,
                        },
                        synchronize_session=False,
                    )
                )
                if reserved != 1:
                    db.rollback()
                    raise HTTPException(409, "Listing is no longer available")
                db.refresh(listing)
                close_offers(db, listing)
                db.add(
                    ProductEvent(
                        user_id=user.id,
                        name="transaction",
                        properties={"listing_id": str(offer.listing_id)},
                    )
                )
        db.commit()
        db.refresh(offer)
        return offer

    if offer.status != OfferStatus.pending:
        raise HTTPException(400, "This offer cannot be updated")
    if action in {"accept", "decline"}:
        if user.id != receiving_user_id:
            raise HTTPException(400, "This offer cannot be updated")
        changes = {
            Offer.status: OfferStatus.accepted
            if action == "accept"
            else OfferStatus.declined
        }
    elif action == "withdraw":
        if user.id != last_offerer_id:
            raise HTTPException(400, "This offer cannot be withdrawn")
        changes = {Offer.status: OfferStatus.withdrawn}
    else:  # counter
        if user.id != receiving_user_id or data is None:
            raise HTTPException(400, "This offer cannot be countered")
        if offer.amount is not None and data.amount == offer.amount:
            raise HTTPException(400, "Choose a different amount for your counteroffer")
        changes = {
            Offer.amount: data.amount,
            Offer.message: data.message,
            Offer.last_offered_by: "buyer" if user.id == offer.buyer_id else "seller",
            Offer.counter_count: Offer.counter_count + 1,
            Offer.expires_at: utcnow() + timedelta(hours=OFFER_EXPIRY_HOURS),
        }

    # Compare-and-update inside one database statement. Concurrent accept,
    # withdrawal, or counteroffer attempts cannot all act on the same version.
    changed = (
        db.query(Offer)
        .filter(
            Offer.id == offer_id,
            Offer.status == OfferStatus.pending,
            Offer.last_offered_by == offer.last_offered_by,
            Offer.counter_count == offer.counter_count,
            Offer.expires_at.isnot(None),
            Offer.expires_at > utcnow(),
        )
        .update(changes, synchronize_session=False)
    )
    if changed != 1:
        db.rollback()
        raise HTTPException(409, "Offer changed or expired. Refresh and try again.")
    db.refresh(offer)

    if action == "counter":
        listing = db.get(Listing, offer.listing_id)
        recipient = db.get(User, last_offerer_id)
        if recipient and recipient.notify_offers:
            db.add(
                Notification(
                    user_id=last_offerer_id,
                    kind="counteroffer",
                    title=f"New counteroffer on {listing.title if listing else 'a listing'}",
                    body=data.message or "A new counteroffer was sent.",
                    url=f"/listing/{offer.listing_id}",
                )
            )
    db.commit()
    db.refresh(offer)
    return offer


@router.post("/crashes", status_code=202)
def record_crash(data: schemas.CrashIn, request: Request, db: Session = Depends(get_db)):
    enforce_rate_limit(f"crash:{client_ip(request)}", 10, 3600, db=db)
    # Anyone can send these, so they may only use part of the daily allowance.
    enforce_rate_limit("crash:everyone", 50, 86400, db=db)
    errors.report_browser_crash(data.name, data.message, data.page, data.places)
    return {"accepted": True}


@router.post("/events", status_code=202)
def record_event(
    data: schemas.EventIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
):
    enforce_rate_limit(f"event:{user.id if user else client_ip(request)}", 240, 60, db=db)
    if not user:
        # Anyone can send these, so together they may only add so many rows a day.
        enforce_rate_limit("event:signed-out", 5000, 86400, db=db)
    # Keep properties bounded and first-party; never accept arbitrary large payloads.
    safe_properties = {str(k)[:20]: str(v)[:140] for k, v in list(data.properties.items())[:3]}
    db.add(
        ProductEvent(user_id=user.id if user else None, name=data.name, properties=safe_properties)
    )
    db.commit()
    return {"accepted": True}
