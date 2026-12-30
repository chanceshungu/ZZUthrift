"""Data model.

Designed so AI features slot in later without schema surgery:
- Listing keeps freeform title/description text (embedding-ready) and an
  `ai_meta` JSON column reserved for computed fields (embeddings ref,
  price suggestions, fraud scores) so new features don't force migrations.
- Messages are plain rows -> easy to feed a moderation / assistance model.
- Ratings are per-listing-per-rater -> clean signal for reputation models.
"""

from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    true,
)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow():
    return datetime.now(UTC)


class ListingType(StrEnum):
    sell = "sell"
    trade = "trade"
    free = "free"


class ListingStatus(StrEnum):
    available = "available"
    sold = "sold"
    traded = "traded"
    archived = "archived"  # expired or manually retired; renewable by owner


class Category(StrEnum):
    clothes = "clothes"
    textbooks = "textbooks"
    tech = "tech"
    dorm = "dorm"
    furniture = "furniture"
    other = "other"


class ItemCondition(StrEnum):
    new = "new"
    like_new = "like_new"
    good = "good"
    fair = "fair"
    poor = "poor"


class ReportStatus(StrEnum):
    open = "open"
    reviewed = "reviewed"
    resolved = "resolved"


class OfferStatus(StrEnum):
    pending = "pending"
    accepted = "accepted"
    declined = "declined"
    withdrawn = "withdrawn"
    expired = "expired"
    completed = "completed"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    terms_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    age_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    suspended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    anonymized_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    name: Mapped[str] = mapped_column(String(120))
    bio: Mapped[str] = mapped_column(Text, default="")
    avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    major: Mapped[str | None] = mapped_column(String(120), nullable=True)
    school_year: Mapped[str | None] = mapped_column(String(40), nullable=True)
    avatar_visibility: Mapped[str] = mapped_column(String(10), default="public")
    bio_visibility: Mapped[str] = mapped_column(String(10), default="public")
    major_visibility: Mapped[str] = mapped_column(String(10), default="public")
    school_year_visibility: Mapped[str] = mapped_column(String(10), default="public")
    notify_messages: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_offers: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_reviews: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_saved_searches: Mapped[bool] = mapped_column(Boolean, default=True)
    notify_browser: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    # Passwordless login: we store only a hash of the one-time code.
    login_code_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    login_code_expires: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    login_code_attempts: Mapped[int] = mapped_column(Integer, default=0)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)

    listings: Mapped[list["Listing"]] = relationship(
        back_populates="owner", foreign_keys="Listing.owner_id"
    )


class Listing(Base):
    __tablename__ = "listings"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(140), index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[Category] = mapped_column(Enum(Category), index=True)
    listing_type: Mapped[ListingType] = mapped_column(Enum(ListingType), index=True)
    status: Mapped[ListingStatus] = mapped_column(
        Enum(ListingStatus), default=ListingStatus.available, index=True
    )
    price: Mapped[float] = mapped_column(Float, default=0.0)  # 0 for free/trade
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    # Listings expire at semester scale; owners can renew. The daily job persists archives.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    # Set when the owner marks sold/traded and picks the buyer from their
    # conversation partners. Links ratings to confirmed transactions.
    sold_to_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    # Reserved for future AI features (embedding ids, price suggestions,
    # moderation flags). JSON keeps it flexible without migrations.
    ai_meta: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    condition: Mapped[ItemCondition | None] = mapped_column(Enum(ItemCondition), nullable=True)
    size: Mapped[str | None] = mapped_column(String(40), nullable=True)
    course_code: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    isbn: Mapped[str | None] = mapped_column(String(20), nullable=True, index=True)
    brand: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    pickup_area: Mapped[str | None] = mapped_column(String(120), nullable=True)
    negotiable: Mapped[bool] = mapped_column(Boolean, default=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)

    owner: Mapped[User] = relationship(back_populates="listings", foreign_keys=[owner_id])
    images: Mapped[list["ListingImage"]] = relationship(
        back_populates="listing", cascade="all, delete-orphan", order_by="ListingImage.position"
    )

    @hybrid_property
    def expired(self) -> bool:
        """Keep expiry consistent before and after the daily archive job."""
        if self.status != ListingStatus.available or self.expires_at is None:
            return False
        deadline = self.expires_at
        if deadline.tzinfo is None:
            deadline = deadline.replace(tzinfo=UTC)
        return deadline <= utcnow()

    @expired.inplace.expression
    @classmethod
    def _expired_expression(cls):
        return (
            (cls.status == ListingStatus.available)
            & cls.expires_at.is_not(None)
            & (cls.expires_at <= utcnow())
        )


class ListingImage(Base):
    __tablename__ = "listing_images"

    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("listings.id"), index=True)
    url: Mapped[str] = mapped_column(String(500))
    position: Mapped[int] = mapped_column(Integer, default=0)

    listing: Mapped[Listing] = relationship(back_populates="images")


class Favorite(Base):
    __tablename__ = "favorites"
    __table_args__ = (UniqueConstraint("user_id", "listing_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("listings.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Conversation(Base):
    """A thread between a buyer and a seller about one listing."""

    __tablename__ = "conversations"
    __table_args__ = (UniqueConstraint("listing_id", "buyer_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("listings.id"), index=True)
    buyer_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    seller_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    listing: Mapped[Listing] = relationship()
    messages: Mapped[list["Message"]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan", order_by="Message.created_at"
    )


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (Index("uq_messages_sender_client", "sender_id", "client_id", unique=True),)

    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id"), index=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    # Chosen by the browser for each draft, so a retried send is stored once.
    client_id: Mapped[str | None] = mapped_column(String(36), nullable=True)

    conversation: Mapped[Conversation] = relationship(back_populates="messages")


class Rating(Base):
    """One rating per rater per listing keeps reputation honest."""

    __tablename__ = "ratings"
    __table_args__ = (UniqueConstraint("rater_id", "listing_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    ratee_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    rater_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    listing_id: Mapped[int] = mapped_column(ForeignKey("listings.id"))
    stars: Mapped[int] = mapped_column(Integer)  # 1-5
    communication: Mapped[int | None] = mapped_column(Integer, nullable=True)
    accuracy: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reliability: Mapped[int | None] = mapped_column(Integer, nullable=True)
    comment: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class WantedPost(Base):
    """Reverse listings: "looking for a Chem 105 textbook".

    Matches against live listings via the same keyword/synonym engine.
    (When semantic search lands, wanted-post matching upgrades for free.
    both call the same Searcher.)
    """

    __tablename__ = "wanted_posts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(140))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[Category] = mapped_column(Enum(Category), index=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)

    user: Mapped[User] = relationship()


class Block(Base):
    __tablename__ = "blocks"
    __table_args__ = (UniqueConstraint("blocker_id", "blocked_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    blocker_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    blocked_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    target_type: Mapped[str] = mapped_column(String(20), index=True)
    target_id: Mapped[int] = mapped_column(Integer, index=True)
    reason: Mapped[str] = mapped_column(String(80))
    details: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[ReportStatus] = mapped_column(Enum(ReportStatus), default=ReportStatus.open)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class ModerationAction(Base):
    __tablename__ = "moderation_actions"

    id: Mapped[int] = mapped_column(primary_key=True)
    admin_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(30))
    target_id: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SavedSearch(Base):
    __tablename__ = "saved_searches"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    query: Mapped[str] = mapped_column(String(140), default="")
    category: Mapped[Category | None] = mapped_column(Enum(Category), nullable=True)
    max_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(40), index=True)
    title: Mapped[str] = mapped_column(String(180))
    body: Mapped[str] = mapped_column(Text, default="")
    url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class Offer(Base):
    __tablename__ = "offers"

    id: Mapped[int] = mapped_column(primary_key=True)
    listing_id: Mapped[int] = mapped_column(ForeignKey("listings.id"), index=True)
    buyer_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    seller_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    amount: Mapped[float | None] = mapped_column(Float, nullable=True)
    message: Mapped[str] = mapped_column(Text, default="")
    last_offered_by: Mapped[str] = mapped_column(String(10), default="buyer")
    counter_count: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[OfferStatus] = mapped_column(Enum(OfferStatus), default=OfferStatus.pending)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    buyer_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    seller_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    listing: Mapped[Listing] = relationship()
    buyer: Mapped[User] = relationship(foreign_keys=[buyer_id])
    seller: Mapped[User] = relationship(foreign_keys=[seller_id])

    @property
    def title(self):
        return self.listing.title

    @property
    def cover(self):
        # A removed listing keeps its name here, but not its photo.
        return next(iter(self.listing.images), None) if self.listing.deleted_at is None else None


class ProductEvent(Base):
    __tablename__ = "product_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(50), index=True)
    properties: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    refresh_token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    # Still accepted until its successor is used, in case the browser never received that one.
    previous_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    remember: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    # The last time this sign-in entered an emailed code. Big admin actions need a recent one.
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, default=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ConsentRecord(Base):
    """Append-only history of accepted terms. User.terms_version holds the latest only."""

    __tablename__ = "consent_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    # Names the archived text in docs/policies/<version>.txt.
    version: Mapped[str] = mapped_column(String(32))
    method: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class JobRun(Base):
    """Heartbeat for scheduled work, shown to operators."""

    __tablename__ = "job_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(40), index=True)
    ok: Mapped[bool] = mapped_column(Boolean)
    detail: Mapped[dict] = mapped_column(JSON, default=dict)
    finished_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class MediaAsset(Base):
    __tablename__ = "media_assets"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    listing_id: Mapped[int | None] = mapped_column(
        ForeignKey("listings.id"), nullable=True, index=True
    )
    url: Mapped[str] = mapped_column(String(500), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class RateLimitCounter(Base):
    """Shared, fixed-window abuse counter. Only a SHA-256 digest of the key is stored."""

    __tablename__ = "rate_limit_counters"

    key_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    window_id: Mapped[int] = mapped_column(Integer, nullable=False)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_used_at: Mapped[int] = mapped_column(Integer, nullable=False)
