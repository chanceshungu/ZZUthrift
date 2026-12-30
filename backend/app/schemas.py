from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictBool, computed_field

from .models import Category, ItemCondition, ListingStatus, ListingType, OfferStatus, ReportStatus
from .storage import variant_urls


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- auth ----
class RequestCodeIn(BaseModel):
    email: EmailStr
    name: str | None = Field(None, max_length=120)  # supplied on register
    terms_version: str | None = Field(None, max_length=32)
    age_confirmed: StrictBool = False


class VerifyCodeIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    terms_version: str | None = Field(None, max_length=32)
    age_confirmed: StrictBool = False
    remember: StrictBool = True


class ModerationIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=3, max_length=1000)  # Private. Only admins see it.
    rule: Literal["prohibited", "scam", "misleading", "harassment", "copyright", "other"] = "other"


class ModerationActionOut(ORM):
    id: int
    admin_id: int
    action: str
    target_id: int
    reason: str
    created_at: datetime


class AdminMember(ORM):
    id: int
    name: str
    email: str
    created_at: datetime
    email_verified_at: datetime | None
    suspended_at: datetime | None
    is_admin: bool
    listing_count: int
    wanted_count: int


class AdminMembers(BaseModel):
    total: int
    items: list[AdminMember]


class AdminItem(BaseModel):
    id: int
    title: str
    created_at: datetime
    owner_id: int
    owner_name: str
    owner_email: str


class AdminListing(AdminItem):
    price: float
    listing_type: ListingType
    status: ListingStatus
    images: list["ImageOut"]


class AdminListings(BaseModel):
    total: int
    items: list[AdminListing]


class AdminWanted(AdminItem):
    description: str


class AdminWantedPosts(BaseModel):
    total: int
    items: list[AdminWanted]


class TokenOut(BaseModel):
    token: str
    user: "UserOut"


class CodeIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class DeleteAccountIn(CodeIn):
    confirm: str = Field(pattern="^DELETE$")


class WebSocketTicket(BaseModel):
    ticket: str
    expires_in: int


# ---- users ----
class UserOut(ORM):
    id: int
    email: str
    name: str
    bio: str
    avatar_url: str | None
    major: str | None = None
    school_year: str | None = None
    avatar_visibility: str = "public"
    bio_visibility: str = "public"
    major_visibility: str = "public"
    school_year_visibility: str = "public"
    notify_messages: bool = True
    notify_offers: bool = True
    notify_reviews: bool = True
    notify_saved_searches: bool = True
    notify_browser: bool = True
    created_at: datetime
    is_admin: bool = False


class UserPublic(ORM):
    id: int
    name: str
    bio: str
    avatar_url: str | None
    major: str | None = None
    school_year: str | None = None
    avatar_visibility: str = "public"
    bio_visibility: str = "public"
    major_visibility: str = "public"
    school_year_visibility: str = "public"
    created_at: datetime
    rating_avg: float | None = None
    rating_count: int = 0
    verified_wsu: bool = False
    completed_sales: int = 0
    response_time_label: str = "New seller"


class BlockedUser(ORM):
    id: int
    name: str


class UserUpdate(BaseModel):
    name: str | None = Field(None, max_length=120)
    bio: str | None = Field(None, max_length=1200)
    avatar_url: str | None = None
    major: str | None = Field(None, max_length=120)
    school_year: str | None = Field(None, max_length=40)
    avatar_visibility: str | None = Field(None, pattern="^(public|wsu|hidden)$")
    bio_visibility: str | None = Field(None, pattern="^(public|wsu|hidden)$")
    major_visibility: str | None = Field(None, pattern="^(public|wsu|hidden)$")
    school_year_visibility: str | None = Field(None, pattern="^(public|wsu|hidden)$")
    notify_messages: bool | None = None
    notify_offers: bool | None = None
    notify_reviews: bool | None = None
    notify_saved_searches: bool | None = None
    notify_browser: bool | None = None


class RatingIn(BaseModel):
    listing_id: int
    stars: int = Field(ge=1, le=5)
    communication: int = Field(ge=1, le=5)
    accuracy: int = Field(ge=1, le=5)
    reliability: int = Field(ge=1, le=5)
    comment: str = Field("", max_length=1000)


class RatingOut(ORM):
    # Reviews are public. Leave out the item so they don't reveal who bought what.
    id: int
    stars: int
    communication: int | None = None
    accuracy: int | None = None
    reliability: int | None = None
    comment: str
    created_at: datetime
    rater_name: str | None = None


# ---- listings ----
class ImageVariant(BaseModel):
    width: int
    url: str


class UploadedImage(ORM):
    url: str

    @computed_field
    @property
    def variants(self) -> list[ImageVariant]:
        return [ImageVariant(width=w, url=u) for w, u in variant_urls(self.url).items()]


class ImageOut(UploadedImage):
    id: int
    position: int


class ListingIn(BaseModel):
    title: str = Field(min_length=3, max_length=140)
    description: str = Field("", max_length=5000)
    category: Category
    listing_type: ListingType
    price: float = Field(ge=0, le=100000, allow_inf_nan=False, default=0)
    image_urls: list[str] = Field(default_factory=list, max_length=8)
    condition: ItemCondition | None = None
    size: str | None = Field(None, max_length=40)
    course_code: str | None = Field(None, max_length=40)
    isbn: str | None = Field(None, max_length=20)
    brand: str | None = Field(None, max_length=80)
    pickup_area: str | None = Field(None, max_length=120)
    negotiable: bool = False


class ListingUpdate(BaseModel):
    title: str | None = Field(None, min_length=3, max_length=140)
    description: str | None = Field(None, max_length=5000)
    category: Category | None = None
    listing_type: ListingType | None = None
    price: float | None = Field(None, ge=0, le=100000, allow_inf_nan=False)
    status: ListingStatus | None = None
    image_urls: list[str] | None = Field(None, max_length=8)
    # When marking sold/traded: which conversation partner got it.
    sold_to_user_id: int | None = None
    condition: ItemCondition | None = None
    size: str | None = Field(None, max_length=40)
    course_code: str | None = Field(None, max_length=40)
    isbn: str | None = Field(None, max_length=20)
    brand: str | None = Field(None, max_length=80)
    pickup_area: str | None = Field(None, max_length=120)
    negotiable: bool | None = None


class ListingOut(ORM):
    id: int
    owner_id: int
    title: str
    description: str
    category: Category
    listing_type: ListingType
    status: ListingStatus
    price: float
    created_at: datetime
    expires_at: datetime | None = None
    sold_to_user_id: int | None = None
    images: list[ImageOut] = Field(default_factory=list)
    owner: UserPublic | None = None
    is_favorited: bool = False
    favorite_count: int = 0
    condition: ItemCondition | None = None
    size: str | None = None
    course_code: str | None = None
    isbn: str | None = None
    brand: str | None = None
    pickup_area: str | None = None
    negotiable: bool = False


class DeletedListingOut(BaseModel):
    id: int
    title: str
    restore_until: datetime


# ---- wanted posts ----
class WantedIn(BaseModel):
    title: str = Field(min_length=3, max_length=140)
    description: str = Field("", max_length=2000)
    category: Category


class WantedOut(ORM):
    id: int
    user_id: int
    title: str
    description: str
    category: Category
    active: bool
    created_at: datetime
    user: UserPublic | None = None
    match_count: int = 0
    matches: list[ListingOut] = Field(default_factory=list)


# ---- messaging ----
class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    client_id: str | None = Field(None, pattern=r"^[0-9a-f-]{36}$")


class MessageOut(ORM):
    id: int
    conversation_id: int
    sender_id: int
    body: str
    created_at: datetime
    read: bool


class ConversationOut(ORM):
    id: int
    listing: ListingOut
    buyer: UserPublic
    seller: UserPublic
    last_message: MessageOut | None = None
    unread_count: int = 0


class StartConversationIn(BaseModel):
    listing_id: int
    body: str = Field(min_length=1, max_length=4000)
    client_id: str | None = Field(None, pattern=r"^[0-9a-f-]{36}$")


class ReportIn(BaseModel):
    target_type: str = Field(pattern="^(listing|user|message|wanted)$")
    target_id: int = Field(gt=0)
    reason: str = Field(min_length=2, max_length=80)
    details: str = Field("", max_length=2000)


class ReportOut(ORM):
    id: int
    reporter_id: int
    target_type: str
    target_id: int
    reason: str
    details: str
    status: ReportStatus
    created_at: datetime


class ReportUpdate(BaseModel):
    status: ReportStatus


class SavedSearchIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    query: str = Field("", max_length=140)
    category: Category | None = None
    max_price: float | None = Field(None, ge=0, le=100000, allow_inf_nan=False)


class SavedSearchOut(ORM):
    id: int
    name: str
    query: str
    category: Category | None
    max_price: float | None
    created_at: datetime


class NotificationOut(ORM):
    id: int
    kind: str
    title: str
    body: str
    url: str | None
    read: bool
    created_at: datetime


class OfferIn(BaseModel):
    listing_id: int
    amount: float | None = Field(None, ge=0, le=100000, allow_inf_nan=False)
    message: str = Field("", max_length=1000)


class CounterOfferIn(BaseModel):
    amount: float = Field(gt=0, le=100000, allow_inf_nan=False)
    message: str = Field("", max_length=1000)


class OfferPerson(ORM):
    id: int
    name: str


class OfferOut(ORM):
    id: int
    title: str
    cover: ImageOut | None
    buyer: OfferPerson
    seller: OfferPerson
    listing_id: int
    buyer_id: int
    seller_id: int
    amount: float | None
    message: str
    last_offered_by: str
    counter_count: int
    status: OfferStatus
    expires_at: datetime | None = None
    buyer_confirmed: bool
    seller_confirmed: bool
    created_at: datetime
    updated_at: datetime


class CrashIn(BaseModel):
    """A crash in the browser. It carries no account, address or page contents."""

    name: str = Field(pattern=r"^[A-Za-z]{1,40}$")
    message: str = Field(max_length=300)
    page: str = Field(pattern=r"^/[a-z/:-]{0,60}$")
    places: list[Annotated[str, Field(pattern=r"^[\w.-]{1,80}\.jsx?:\d{1,7}:\d{1,7}$")]] = Field(
        min_length=1, max_length=20
    )


class EventIn(BaseModel):
    name: str = Field(
        pattern="^(visit|register|verify|create_listing|view_listing|message|transaction|rating|search_no_results)$"
    )
    properties: dict = Field(default_factory=dict)
