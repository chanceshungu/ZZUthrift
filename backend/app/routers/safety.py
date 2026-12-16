from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from .. import schemas
from ..auth import enforce_rate_limit, get_current_user, get_optional_user
from ..database import get_db
from ..models import (
    Block,
    Listing,
    ListingStatus,
    ListingType,
    Message,
    Notification,
    Offer,
    OfferStatus,
    ProductEvent,
    Report,
    SavedSearch,
    User,
    utcnow,
)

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
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"report:{user.id}", 10, 3600, db=db)
    models = {"listing": Listing, "user": User, "message": Message}
    if not db.get(models[data.target_type], data.target_id):
        raise HTTPException(404, "Reported item not found")
    report = Report(reporter_id=user.id, **data.model_dump())
    db.add(report)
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
        db.commit()
    return {"blocked": True}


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
    listing = db.get(Listing, data.listing_id)
    if not listing or listing.deleted_at is not None:
        raise HTTPException(404, "Listing not found")
    if listing.status != ListingStatus.available or listing.expired:
        raise HTTPException(400, "This listing is no longer available")
    if listing.owner_id == user.id:
        raise HTTPException(400, "You cannot make an offer on your own listing")
    if (
        db.query(Block)
        .filter(
            ((Block.blocker_id == user.id) & (Block.blocked_id == listing.owner_id))
            | ((Block.blocker_id == listing.owner_id) & (Block.blocked_id == user.id))
        )
        .first()
    ):
        raise HTTPException(403, "You cannot interact with this seller")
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


@router.post("/events", status_code=202)
def record_event(
    data: schemas.EventIn,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
):
    # Keep properties bounded and first-party; never accept arbitrary large payloads.
    safe_properties = {str(k)[:60]: str(v)[:300] for k, v in list(data.properties.items())[:20]}
    db.add(
        ProductEvent(user_id=user.id if user else None, name=data.name, properties=safe_properties)
    )
    db.commit()
    return {"accepted": True}
