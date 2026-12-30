"""Passwordless auth for WSU students.

Flow:
1. POST /auth/request-code with a @wsu.edu email -> we email a 6-digit code
   (in dev, the code is returned in the
   response when DEBUG=true so you can test without an SMTP server).
2. POST /auth/verify with email + code -> JWT bearer token.

Only wsu.edu addresses may register/log in. No passwords stored, ever.
"""

import hashlib
import hmac
import ipaddress
import os
import secrets
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import Depends, HTTPException, Request, Response, WebSocket
from sqlalchemy import case
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from . import mail
from .database import engine, get_db
from .models import AuthSession, RateLimitCounter, User

ENVIRONMENT = os.getenv("ENVIRONMENT", "development").lower()
JWT_SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")
JWT_ALG = "HS256"
ACCESS_TOKEN_TTL_MINUTES = 15
REFRESH_TOKEN_TTL_DAYS = 30
MAX_SESSION_DAYS = 180  # Even with visits, so a lost phone or a former student's sign-in ends.
SHARED_COMPUTER_TTL_HOURS = 12  # Some browsers keep the cookie after closing, so the server ends it too.
# Admins can see everyone's email address, so their sign-ins end sooner.
ADMIN_SESSION_HOURS = 12
MAX_ADMIN_SESSION_DAYS = 7
ADMIN_CODE_MINUTES = 15  # How long one emailed code allows big admin actions.
NEW_DEVICE_EMAILS_PER_DAY = 15  # The bell shows them all. Emails share the daily allowance with codes.
CODE_TTL_MINUTES = 10
DEBUG = os.getenv("ZZU_DEBUG", "false" if ENVIRONMENT == "production" else "true").lower() in {
    "1",
    "true",
    "yes",
    "on",
}

ALLOWED_DOMAIN = os.getenv("ALLOWED_EMAIL_DOMAIN", "wsu.edu")
MAX_CODE_ATTEMPTS = int(os.getenv("MAX_CODE_ATTEMPTS", "5"))
TERMS_VERSION = "2027-01-03"


def eligible(user: User | None) -> bool:
    return bool(
        user and user.suspended_at is None and user.anonymized_at is None
        and user.terms_version == TERMS_VERSION and user.terms_accepted_at
        and user.age_confirmed_at
    )

def enforce_rate_limit(
    key: str, limit: int, window_seconds: int, db: Session | None = None
) -> None:
    """Atomic, shared fixed-window limit; works across API workers on SQLite/Postgres.

    Retains only an HMAC of the client key (not its email address or IP).
    A database failure fails closed rather than silently disabling abuse controls.
    """
    if limit < 1 or window_seconds < 1:
        raise ValueError("Rate-limit window and limit must be positive")
    now_seconds = int(time.time())
    slot = now_seconds // window_seconds
    digest = hmac.new(
        JWT_SECRET.encode(), f"{window_seconds}:{key}".encode(), hashlib.sha256
    ).hexdigest()
    if engine.dialect.name == "postgresql":
        insert = postgres_insert
    elif engine.dialect.name == "sqlite":
        insert = sqlite_insert
    else:
        raise RuntimeError("Shared rate limiter requires PostgreSQL or SQLite")
    table = RateLimitCounter.__table__
    statement = insert(table).values(
        key_hash=digest, window_id=slot, count=1, last_used_at=now_seconds
    )
    statement = statement.on_conflict_do_update(
        index_elements=[table.c.key_hash],
        set_={
            "window_id": slot,
            "last_used_at": now_seconds,
            "count": case(
                (table.c.window_id == slot, table.c.count + 1),
                else_=1,
            ),
        },
    ).returning(table.c.count)
    if db is not None:
        count = db.execute(statement).scalar_one()
        db.commit()  # Persist the attempt even if the handler later rejects the request.
    else:
        with engine.begin() as connection:
            count = connection.execute(statement).scalar_one()
    if count > limit:
        raise HTTPException(429, "Too many attempts. Please wait and try again.")


def validate_production_config() -> None:
    if ENVIRONMENT != "production":
        return
    if DEBUG:
        raise RuntimeError("ZZU_DEBUG must be false in production")
    if ALLOWED_DOMAIN != "wsu.edu":
        raise RuntimeError("Production must only accept the wsu.edu email domain")
    if JWT_SECRET in {"dev-secret-change-me", "change-me-in-prod"} or len(JWT_SECRET) < 32:
        raise RuntimeError("JWT_SECRET must be a unique value of at least 32 characters")
    mail.validate_mail_config()
    if not os.getenv("DATABASE_URL", "").startswith("postgresql"):
        raise RuntimeError("Production requires a PostgreSQL DATABASE_URL")
    if os.getenv("STORAGE_BACKEND") != "s3":
        raise RuntimeError("Production requires durable S3-compatible storage")
    if not os.getenv("S3_BUCKET") or not os.getenv("S3_PUBLIC_BASE_URL", "").startswith("https://"):
        raise RuntimeError("Production requires S3_BUCKET and an HTTPS S3_PUBLIC_BASE_URL")
    allowed_origins = [item.strip() for item in os.getenv("CORS_ORIGINS", "").split(",")]
    if not allowed_origins or any(not item.startswith("https://") or "*" in item for item in allowed_origins):
        raise RuntimeError("Production CORS_ORIGINS must contain exact HTTPS origins")


def is_wsu_email(email: str) -> bool:
    email = email.strip().lower()
    return email.endswith("@" + ALLOWED_DOMAIN) or email.endswith("." + ALLOWED_DOMAIN)


def client_ip(request: Request) -> str:
    """Identify the visitor behind the host's proxy, for rate limits only.

    Name the proxy's header only where the proxy always overwrites it. Otherwise
    a visitor could send their own value.
    """
    name = os.getenv("CLIENT_IP_HEADER", "").strip()
    try:
        ip = ipaddress.ip_address(request.headers.get(name, "").strip() if name else request.client.host)
        # One IPv6 connection owns a whole /64 and could use a new address for every request.
        return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)
    except (AttributeError, ValueError):
        return request.client.host if request.client else "unknown"


def _hash_code(code: str, purpose: str = "") -> str:
    # A code emailed for one purpose never works for another.
    return hmac.new(JWT_SECRET.encode(), f"{purpose}{code}".encode(), hashlib.sha256).hexdigest()


def issue_login_code(user: User, purpose: str = "") -> str:
    code = f"{secrets.randbelow(1_000_000):06d}"
    user.login_code_hash = _hash_code(code, purpose)
    user.login_code_expires = datetime.now(UTC) + timedelta(minutes=CODE_TTL_MINUTES)
    user.login_code_attempts = 0
    return code


def check_login_code(user: User, code: str, purpose: str = "") -> bool:
    if not user.login_code_hash or not user.login_code_expires:
        return False
    expires = user.login_code_expires
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if datetime.now(UTC) > expires:
        return False
    if user.login_code_attempts >= MAX_CODE_ATTEMPTS:
        return False
    return secrets.compare_digest(user.login_code_hash, _hash_code(code, purpose))


def count_failed_code(user: User, db: Session) -> None:
    """Count wrong codes atomically and discard the code at the limit."""
    if not user.login_code_hash:
        return
    next_attempt = User.login_code_attempts + 1
    locked_out = next_attempt >= MAX_CODE_ATTEMPTS
    db.query(User).filter(
        User.id == user.id, User.login_code_hash == user.login_code_hash
    ).update(
        {
            User.login_code_attempts: next_attempt,
            User.login_code_hash: case((locked_out, None), else_=User.login_code_hash),
            User.login_code_expires: case((locked_out, None), else_=User.login_code_expires),
        },
        synchronize_session=False,
    )
    db.commit()


def send_deletion_email(to_email: str, code: str) -> None:
    mail.deliver(
        to_email,
        "Confirm your ZZU Thrift account deletion",
        "Delete your account?",
        "Entering this code deletes it for good.",
        f"It works for {CODE_TTL_MINUTES} minutes. Didn't ask for this? Don't share the code. "
        "Sign in and choose Sign out everywhere in Settings.",
        code,
    )


def send_admin_code_email(to_email: str, code: str) -> None:
    mail.deliver(
        to_email,
        "Your ZZU Thrift admin code",
        "Confirm it's you",
        "Enter this code to make changes as an admin.",
        f"It works once, for {CODE_TTL_MINUTES} minutes. Didn't ask for this? Someone may be using your "
        "account. Don't share the code. Sign in and choose Sign out everywhere in Settings.",
        code,
    )


def send_new_device_email(to_email: str) -> None:
    try:
        enforce_rate_limit(f"new-device:{to_email}", 3, 86400)
        enforce_rate_limit("new-device:everyone", NEW_DEVICE_EMAILS_PER_DAY, 86400)
    except HTTPException:
        return
    mail.deliver(
        to_email,
        "ZZU Thrift sign-in from a new device",
        "Was this you?",
        "Your account was just used to sign in on a new phone, computer or browser.",
        "If it was you, there's nothing to do. If not, change your WSU password, then choose Sign out everywhere.",
        "",
        "Open Settings",
        "/settings",
    )


def send_code_email(to_email: str, code: str) -> None:
    if not is_wsu_email(to_email):
        return
    mail.deliver(
        to_email,
        "Your ZZU Thrift sign-in code",
        "Hey Coug, come on in",
        "Enter this code to sign in.",
        f"It works once, for {CODE_TTL_MINUTES} minutes. We'll never ask you to share it. "
        "Didn't ask for it? You can ignore this email.",
        code,
    )


def send_notification_email(to_email: str, subject: str, body: str, label: str, path: str) -> None:
    """In-app notifications still work when outbound alerts are disabled."""
    if os.getenv("EMAIL_NOTIFICATIONS", "true").lower() in {"false", "0", "off"}:
        return
    if not is_wsu_email(to_email) or (mail.provider() == "smtp" and not os.getenv("SMTP_HOST")):
        return
    try:
        enforce_rate_limit(f"notify-recipient:{to_email.strip().lower()}", 20, 3600)
        enforce_rate_limit("notify-global", 300, 3600)
    except HTTPException:
        return
    mail.deliver(to_email, subject, "We found one for you", body, "Good finds go fast.", "", label, path)


def send_report_alert(to_email: str) -> None:
    """Operators must hear about reports even while optional alerts are off."""
    try:
        enforce_rate_limit(f"report-alert:{to_email.strip().lower()}", 10, 86400)
    except HTTPException:
        return  # Every report still shows in Operations.
    mail.deliver(
        to_email,
        "New report on ZZU Thrift",
        "A report needs you",
        "Someone flagged something on the site.",
        "The details stay on the site, so you'll need to be signed in.",
        "",
        "Review the report",
        "/admin",
    )


def make_token(user: User, session_id: int) -> str:
    payload = {
        "sub": str(user.id),
        "sid": session_id,
        "exp": datetime.now(UTC) + timedelta(minutes=ACCESS_TOKEN_TTL_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def _hash(refresh_token: str) -> str:
    return hashlib.sha256(refresh_token.encode()).hexdigest()


def _session_end(remember: bool, user: User) -> datetime:
    if user.is_admin:
        length = timedelta(hours=ADMIN_SESSION_HOURS)
    else:
        length = timedelta(days=REFRESH_TOKEN_TTL_DAYS) if remember else timedelta(hours=SHARED_COMPUTER_TTL_HOURS)
    return datetime.now(UTC) + length


def create_session(user: User, remember: bool, db: Session) -> tuple[str, str]:
    refresh_token = secrets.token_urlsafe(48)
    session = AuthSession(
        user_id=user.id,
        refresh_token_hash=_hash(refresh_token),
        remember=remember,
        expires_at=_session_end(remember, user),
    )
    db.add(session)
    db.flush()
    return make_token(user, session.id), refresh_token


def session_from_refresh(refresh_token: str, db: Session) -> AuthSession | None:
    token_hash = _hash(refresh_token)
    session = db.query(AuthSession).filter(
        (AuthSession.refresh_token_hash == token_hash) | (AuthSession.previous_token_hash == token_hash),
        AuthSession.revoked.is_(False),
    ).first()
    if not session:
        return None
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if expires <= datetime.now(UTC):
        return None
    return session


def rotate_session(session: AuthSession, user: User, presented: str) -> tuple[str, str]:
    """Swap the key and restart the clock. One key always leads to the same next key, so two tabs
    refreshing together, or a retry after a lost answer, agree on it."""
    refresh_token = hmac.new(JWT_SECRET.encode(), f"refresh:{presented}".encode(), hashlib.sha256).hexdigest()
    session.previous_token_hash = _hash(presented)
    session.refresh_token_hash = _hash(refresh_token)
    started = session.created_at.replace(tzinfo=UTC)
    longest = timedelta(days=MAX_ADMIN_SESSION_DAYS if user.is_admin else MAX_SESSION_DAYS)
    session.expires_at = min(_session_end(session.remember, user), started + longest)
    return make_token(user, session.id), refresh_token


def device_mark(user: User) -> str:
    return hmac.new(JWT_SECRET.encode(), f"device:{user.id}".encode(), hashlib.sha256).hexdigest()


def knows_device(request: Request, user: User) -> bool:
    return secrets.compare_digest(request.cookies.get("zzu_device", "").encode(), device_mark(user).encode())


def set_refresh_cookie(
    response: Response, refresh_token: str, remember: bool, request: Request, user: User
) -> None:
    # The mark only says that this browser has used the account before. It signs nobody in.
    for name, value, days in (
        ("zzu_refresh", refresh_token, REFRESH_TOKEN_TTL_DAYS), ("zzu_device", device_mark(user), MAX_SESSION_DAYS)
    ):
        response.set_cookie(
            name,
            value,
            max_age=days * 86400 if remember else None,
            httponly=True,
            secure=os.getenv("ENVIRONMENT", "development").lower() == "production",
            samesite=os.getenv("REFRESH_COOKIE_SAMESITE", "lax"),
            path=request.scope.get("root_path", "").rstrip("/") + "/auth",
        )


def clear_refresh_cookie(response: Response, request: Request) -> None:
    response.delete_cookie("zzu_refresh", path=request.scope.get("root_path", "").rstrip("/") + "/auth")


def enforce_trusted_origin(request: Request | WebSocket) -> None:
    origins = request.headers.getlist("origin")
    default = "http://localhost:5173,http://127.0.0.1:5173"
    allowed = {item.strip() for item in os.getenv("CORS_ORIGINS", default).split(",")}
    if origins and (len(origins) != 1 or not origins[0] or origins[0] not in allowed):
        raise HTTPException(403, "Untrusted request origin")


@dataclass(frozen=True)
class AccessGrant:
    user_id: int
    session_id: int
    expires_at: float

    def session_deadline(self, db: Session) -> float | None:
        """Recheck the server-side session even after issuing a WebSocket ticket."""
        session = db.get(AuthSession, self.session_id)
        if not session or session.revoked or session.user_id != self.user_id:
            return None
        if not eligible(db.get(User, self.user_id)):
            return None
        expiry = session.expires_at
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=UTC)
        deadline = min(self.expires_at, expiry.timestamp())
        return deadline if deadline > time.time() else None


def get_access_grant(request: Request, db: Session = Depends(get_db)) -> AccessGrant:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "Not signed in")
    try:
        payload = jwt.decode(auth[7:], JWT_SECRET, algorithms=[JWT_ALG])
        grant = AccessGrant(int(payload["sub"]), int(payload["sid"]), int(payload["exp"]))
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        raise HTTPException(401, "Session expired. Sign in again.") from None
    if grant.session_deadline(db) is None:
        raise HTTPException(401, "Session expired. Sign in again.")
    return grant


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    grant = get_access_grant(request, db)
    user = db.get(User, grant.user_id)
    if not user:
        raise HTTPException(401, "Account not found")
    return user


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    try:
        return get_current_user(request, db)
    except HTTPException:
        return None
