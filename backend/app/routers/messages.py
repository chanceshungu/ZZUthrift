from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from .. import schemas
from ..auth import enforce_rate_limit, get_current_user
from ..database import get_db
from ..models import Block, Conversation, Listing, ListingStatus, Message, Notification, User
from ..moderation import ensure_allowed_text
from ..profile_privacy import apply_profile_privacy, hide_buyer
from ..ws import manager

router = APIRouter(prefix="/conversations", tags=["messaging"])


def _total_unread(user_id: int, db: Session) -> int:
    return (
        db.query(func.count(Message.id))
        .join(Conversation, Conversation.id == Message.conversation_id)
        .filter(
            (Conversation.buyer_id == user_id) | (Conversation.seller_id == user_id),
            Message.read.is_(False),
            Message.sender_id != user_id,
        )
        .scalar()
        or 0
    )


def _blocked(db: Session, first_id: int, second_id: int) -> bool:
    return (
        db.query(Block)
        .filter(
            ((Block.blocker_id == first_id) & (Block.blocked_id == second_id))
            | ((Block.blocker_id == second_id) & (Block.blocked_id == first_id))
        )
        .first()
        is not None
    )


def _push_message(recipient_id: int, msg: Message, db: Session):
    """Fire-and-forget live push; polling fallback covers dropped sockets."""
    manager.send_threadsafe(
        recipient_id,
        {
            "type": "message",
            "conversation_id": msg.conversation_id,
            "message": schemas.MessageOut.model_validate(msg).model_dump(mode="json"),
            "unread": _total_unread(recipient_id, db),
        },
    )


def _already_sent(db: Session, user: User, client_id: str | None) -> Message | None:
    """Find the first copy of a message the browser is retrying."""
    if not client_id:
        return None
    return db.query(Message).filter_by(sender_id=user.id, client_id=client_id).first()


def _conversation_out(
    c: Conversation,
    viewer: User,
    db: Session,
    last: Message | None = None,
    unread: int | None = None,
) -> schemas.ConversationOut:
    if last is None:
        last = c.messages[-1] if c.messages else None
    if unread is None:
        unread = sum(1 for m in c.messages if not m.read and m.sender_id != viewer.id)
    return schemas.ConversationOut(
        id=c.id,
        listing=hide_buyer(schemas.ListingOut.model_validate(c.listing), viewer),
        buyer=apply_profile_privacy(
            schemas.UserPublic.model_validate(db.get(User, c.buyer_id)),
            db.get(User, c.buyer_id),
            viewer,
        ),
        seller=apply_profile_privacy(
            schemas.UserPublic.model_validate(db.get(User, c.seller_id)),
            db.get(User, c.seller_id),
            viewer,
        ),
        last_message=schemas.MessageOut.model_validate(last) if last else None,
        unread_count=unread,
    )


@router.get("", response_model=list[schemas.ConversationOut])
def inbox(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    convos = (
        db.query(Conversation)
        .options(
            joinedload(Conversation.listing).joinedload(Listing.images),
        )
        .filter((Conversation.buyer_id == user.id) | (Conversation.seller_id == user.id))
        .all()
    )
    convo_ids = [convo.id for convo in convos]
    unread_by_convo = {}
    last_by_convo = {}
    if convo_ids:
        unread_by_convo = dict(
            db.query(Message.conversation_id, func.count(Message.id))
            .filter(
                Message.conversation_id.in_(convo_ids),
                Message.read.is_(False),
                Message.sender_id != user.id,
            )
            .group_by(Message.conversation_id)
            .all()
        )
        latest = (
            db.query(Message.conversation_id, func.max(Message.created_at).label("created_at"))
            .filter(Message.conversation_id.in_(convo_ids))
            .group_by(Message.conversation_id)
            .subquery()
        )
        last_by_convo = {
            message.conversation_id: message
            for message in db.query(Message)
            .join(
                latest,
                (Message.conversation_id == latest.c.conversation_id)
                & (Message.created_at == latest.c.created_at),
            )
            .all()
        }
    out = [
        _conversation_out(
            convo,
            user,
            db,
            last=last_by_convo.get(convo.id),
            unread=unread_by_convo.get(convo.id, 0),
        )
        for convo in convos
    ]
    out.sort(key=lambda c: c.last_message.created_at if c.last_message else "", reverse=True)
    return out


@router.get("/unread-count")
def unread_count(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return {"unread": _total_unread(user.id, db)}


@router.post("", response_model=schemas.ConversationOut, status_code=201)
def start_conversation(
    data: schemas.StartConversationIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"message:{user.id}", 30, 60, db=db)
    ensure_allowed_text(data.body)
    listing = db.get(Listing, data.listing_id)
    if not listing:
        raise HTTPException(404, "Listing not found")
    if listing.owner_id == user.id:
        raise HTTPException(400, "That's your own listing")
    if listing.deleted_at is not None or listing.status != ListingStatus.available or listing.expired:
        raise HTTPException(400, "This listing is no longer available")
    if _blocked(db, user.id, listing.owner_id):
        raise HTTPException(403, "You cannot interact with this seller")
    if db.get(User, listing.owner_id).suspended_at:
        raise HTTPException(403, "This account is unavailable")
    sent = _already_sent(db, user, data.client_id)
    if sent:
        return _conversation_out(sent.conversation, user, db)

    convo = db.query(Conversation).filter_by(listing_id=listing.id, buyer_id=user.id).first()
    if not convo:
        convo = Conversation(listing_id=listing.id, buyer_id=user.id, seller_id=listing.owner_id)
        db.add(convo)
        db.flush()
    msg = Message(conversation_id=convo.id, sender_id=user.id, body=data.body, client_id=data.client_id)
    db.add(msg)
    recipient = db.get(User, listing.owner_id)
    if recipient.notify_messages:
        db.add(
            Notification(
                user_id=recipient.id,
                kind="message",
                title=f"New message from {user.name}",
                body=f"About {listing.title}",
                url=f"/inbox/{convo.id}",
            )
        )
    db.commit()
    db.refresh(convo)
    last = convo.messages[-1] if convo.messages else None
    if last:
        _push_message(convo.seller_id if user.id == convo.buyer_id else convo.buyer_id, last, db)
    return _conversation_out(convo, user, db)


@router.get("/{convo_id}", response_model=schemas.ConversationOut)
def get_conversation(
    convo_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    convo = (
        db.query(Conversation)
        .options(
            joinedload(Conversation.messages),
            joinedload(Conversation.listing).joinedload(Listing.images),
        )
        .filter(Conversation.id == convo_id)
        .first()
    )
    if not convo or user.id not in (convo.buyer_id, convo.seller_id):
        raise HTTPException(404, "Conversation not found")
    other_id = convo.seller_id if user.id == convo.buyer_id else convo.buyer_id
    if _blocked(db, user.id, other_id):
        raise HTTPException(403, "Messaging is unavailable for this conversation")
    return _conversation_out(convo, user, db)


@router.get("/{convo_id}/messages", response_model=list[schemas.MessageOut])
def get_messages(
    convo_id: int,
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    convo = db.get(Conversation, convo_id)
    if not convo or user.id not in (convo.buyer_id, convo.seller_id):
        raise HTTPException(404, "Conversation not found")
    other_id = convo.seller_id if user.id == convo.buyer_id else convo.buyer_id
    if _blocked(db, user.id, other_id):
        raise HTTPException(403, "Messaging is unavailable for this conversation")
    # Opening a thread marks the other side's messages as read.
    messages = list(
        reversed(
            db.query(Message)
            .filter_by(conversation_id=convo.id)
            .order_by(Message.created_at.desc(), Message.id.desc())
            .offset(offset)
            .limit(limit)
            .all()
        )
    )
    changed = False
    for m in messages:
        if m.sender_id != user.id and not m.read:
            m.read = True
            changed = True
    if changed:
        db.commit()
    return messages


@router.post("/{convo_id}/messages", response_model=schemas.MessageOut, status_code=201)
def send_message(
    convo_id: int,
    data: schemas.MessageIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    enforce_rate_limit(f"message:{user.id}", 30, 60, db=db)
    ensure_allowed_text(data.body)
    convo = db.get(Conversation, convo_id)
    if not convo or user.id not in (convo.buyer_id, convo.seller_id):
        raise HTTPException(404, "Conversation not found")
    other_id = convo.seller_id if user.id == convo.buyer_id else convo.buyer_id
    if _blocked(db, user.id, other_id):
        raise HTTPException(403, "Messaging is unavailable for this conversation")
    if db.get(User, other_id).suspended_at:
        raise HTTPException(403, "Messaging is unavailable for this conversation")
    sent = _already_sent(db, user, data.client_id)
    if sent:
        if sent.conversation_id != convo_id:
            raise HTTPException(409, "This message was already sent")
        return sent
    msg = Message(conversation_id=convo_id, sender_id=user.id, body=data.body, client_id=data.client_id)
    db.add(msg)
    recipient = db.get(User, other_id)
    if recipient.notify_messages:
        db.add(
            Notification(
                user_id=recipient.id,
                kind="message",
                title=f"New message from {user.name}",
                body=f"About {convo.listing.title}",
                url=f"/inbox/{convo.id}",
            )
        )
    db.commit()
    db.refresh(msg)
    _push_message(convo.seller_id if user.id == convo.buyer_id else convo.buyer_id, msg, db)
    return msg
