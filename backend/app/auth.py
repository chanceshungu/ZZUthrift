"""Passwordless auth for WSU students.

Flow:
1. POST /auth/request-code with a @wsu.edu email -> we email a 6-digit code
   (in dev, the code is printed to the server console and returned in the
   response when DEBUG=true so you can test without an SMTP server).
2. POST /auth/verify with email + code -> JWT bearer token.

Only wsu.edu addresses may register/log in. No passwords stored, ever.
"""

import hashlib
import hmac
import os
import secrets
import smtplib
import time
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage

import jwt
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import case
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .database import engine, get_db
from .models import AuthSession, RateLimitCounter, User

ENVIRONMENT = os.getenv("ENVIRONMENT", "development").lower()
JWT_SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")
JWT_ALG = "HS256"
ACCESS_TOKEN_TTL_MINUTES = 15
REFRESH_TOKEN_TTL_DAYS = 30
CODE_TTL_MINUTES = 10
DEBUG = os.getenv("ZZU_DEBUG", "false" if ENVIRONMENT == "production" else "true").lower() in {
    "1",
    "true",
    "yes",
    "on",
}

ALLOWED_DOMAIN = os.getenv("ALLOWED_EMAIL_DOMAIN", "wsu.edu")
MAX_CODE_ATTEMPTS = int(os.getenv("MAX_CODE_ATTEMPTS", "5"))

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
    if not os.getenv("SMTP_HOST") or not os.getenv("SMTP_FROM"):
        raise RuntimeError("SMTP_HOST and SMTP_FROM are required in production")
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


def _hash_code(code: str) -> str:
    return hmac.new(JWT_SECRET.encode(), code.encode(), hashlib.sha256).hexdigest()


def issue_login_code(user: User) -> str:
    code = f"{secrets.randbelow(1_000_000):06d}"
    user.login_code_hash = _hash_code(code)
    user.login_code_expires = datetime.now(UTC) + timedelta(minutes=CODE_TTL_MINUTES)
    user.login_code_attempts = 0
    return code


def check_login_code(user: User, code: str) -> bool:
    if not user.login_code_hash or not user.login_code_expires:
        return False
    expires = user.login_code_expires
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if datetime.now(UTC) > expires:
        return False
    if user.login_code_attempts >= MAX_CODE_ATTEMPTS:
        return False
    return secrets.compare_digest(user.login_code_hash, _hash_code(code))


def send_code_email(to_email: str, code: str) -> None:
    """Send the login code. Falls back to console logging in dev."""
    host = os.getenv("SMTP_HOST")
    if not host:
        print(f"\n  [ZZU Thrift] Login code for {to_email}: {code}\n")
        return
    msg = EmailMessage()
    msg["Subject"] = f"Your ZZU Thrift login code: {code}"
    msg["From"] = os.getenv("SMTP_FROM", "no-reply@zzuthrift.app")
    msg["To"] = to_email
    msg.set_content(
        f"Go Cougs!\n\nYour one-time login code is: {code}\n"
        f"It expires in {CODE_TTL_MINUTES} minutes.\n\n"
        "If you didn't request this, you can ignore this email."
    )
    with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587"))) as s:
        s.starttls()
        user, pw = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
        if user and pw:
            s.login(user, pw)
        s.send_message(msg)


def send_notification_email(to_email: str, subject: str, body: str) -> None:
    """Deliver an alert when SMTP is configured; in-app alerts remain the source of truth."""
    host = os.getenv("SMTP_HOST")
    if not host or not is_wsu_email(to_email):
        return
    # Bound background notifications independently from login-code requests.
    # This is a per-process safeguard, not a substitute for provider-level limits.
    try:
        enforce_rate_limit(f"notify-recipient:{to_email.strip().lower()}", 20, 3600)
        enforce_rate_limit("notify-global", 300, 3600)
    except HTTPException:
        return
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = os.getenv("SMTP_FROM", "no-reply@zzuthrift.app")
    msg["To"] = to_email
    msg.set_content(f"Go Cougs!\n\n{body}\n\nOpen ZZU Thrift to see the details.")
    with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587"))) as smtp:
        smtp.starttls()
        smtp_user, smtp_password = os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD")
        if smtp_user and smtp_password:
            smtp.login(smtp_user, smtp_password)
        smtp.send_message(msg)


def make_token(user: User, session_id: int) -> str:
    payload = {
        "sub": str(user.id),
        "sid": session_id,
        "exp": datetime.now(UTC) + timedelta(minutes=ACCESS_TOKEN_TTL_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def create_session(user: User, db: Session) -> tuple[str, str]:
    refresh_token = secrets.token_urlsafe(48)
    session = AuthSession(
        user_id=user.id,
        refresh_token_hash=hashlib.sha256(refresh_token.encode()).hexdigest(),
        expires_at=datetime.now(UTC) + timedelta(days=REFRESH_TOKEN_TTL_DAYS),
    )
    db.add(session)
    db.flush()
    return make_token(user, session.id), refresh_token


def session_from_refresh(refresh_token: str, db: Session) -> AuthSession | None:
    token_hash = hashlib.sha256(refresh_token.encode()).hexdigest()
    session = db.query(AuthSession).filter_by(refresh_token_hash=token_hash, revoked=False).first()
    if not session:
        return None
    expires = session.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if expires <= datetime.now(UTC):
        return None
    return session


def rotate_session(session: AuthSession, user: User) -> tuple[str, str]:
    refresh_token = secrets.token_urlsafe(48)
    session.refresh_token_hash = hashlib.sha256(refresh_token.encode()).hexdigest()
    return make_token(user, session.id), refresh_token


def set_refresh_cookie(response: Response, refresh_token: str) -> None:
    response.set_cookie(
        "zzu_refresh",
        refresh_token,
        max_age=REFRESH_TOKEN_TTL_DAYS * 86400,
        httponly=True,
        secure=os.getenv("ENVIRONMENT", "development").lower() == "production",
        samesite=os.getenv("REFRESH_COOKIE_SAMESITE", "lax"),
        path="/auth",
    )


def enforce_trusted_origin(request: Request) -> None:
    origin = request.headers.get("Origin")
    allowed = {
        item.strip() for item in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
    }
    if origin and origin not in allowed:
        raise HTTPException(403, "Untrusted request origin")


def session_id_from_request(request: Request) -> int | None:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    try:
        return int(jwt.decode(auth_header[7:], JWT_SECRET, algorithms=[JWT_ALG])["sid"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def decode_token(token: str) -> int | None:
    """Bare token -> user id (or None). Used by the WebSocket endpoint,
    where there's no Authorization header."""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
        return int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def decode_token_details(token: str) -> tuple[int, int, int] | None:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
        return int(payload["sub"]), int(payload["sid"]), int(payload["exp"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "Not signed in")
    try:
        payload = jwt.decode(auth[7:], JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(401, "Session expired. Sign in again.") from None
    session = db.get(AuthSession, int(payload.get("sid", 0)))
    if not session or session.revoked or session.user_id != int(payload["sub"]):
        raise HTTPException(401, "Session expired. Sign in again.")
    user = db.get(User, int(payload["sub"]))
    if not user:
        raise HTTPException(401, "Account not found")
    return user


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    try:
        return get_current_user(request, db)
    except HTTPException:
        return None
