import os

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from .. import auth, schemas, site_alerts, ws
from ..database import get_db
from ..models import AuthSession, ConsentRecord, Notification, ProductEvent, User, utcnow
from ..moderation import ensure_allowed_text, ensure_own_name

router = APIRouter(prefix="/auth", tags=["auth"])

# A whole classroom can share one address on campus Wi-Fi. Each email has its own, much lower limit.
CODES_PER_NETWORK = int(os.getenv("CODES_PER_NETWORK", "150"))
# The free email plan sends 100 a day. Codes for new accounts stop here, so members can still sign in.
NEW_ACCOUNT_CODES_PER_DAY = int(os.getenv("NEW_ACCOUNT_CODES_PER_DAY", "60"))
NEW_ACCOUNT_CODES_PER_NETWORK = int(os.getenv("NEW_ACCOUNT_CODES_PER_NETWORK", "40"))


def _count_new_account_code(client_ip: str, db: Session) -> None:
    try:
        auth.enforce_rate_limit(f"new-ip:{client_ip}", NEW_ACCOUNT_CODES_PER_NETWORK, 86400, db=db)
        auth.enforce_rate_limit("new-everyone", NEW_ACCOUNT_CODES_PER_DAY, 86400, db=db)
    except HTTPException:
        raise HTTPException(503, "New sign-ups are full for today. Please try again tomorrow.") from None


@router.post("/request-code")
def request_code(
    data: schemas.RequestCodeIn,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    email = data.email.strip().lower()
    client_ip = auth.client_ip(request)
    auth.enforce_rate_limit(f"otp-ip:{client_ip}", CODES_PER_NETWORK, 600, db=db)
    # Counted per network too, so a stranger asking for your codes doesn't lock you out.
    auth.enforce_rate_limit(f"otp-email:{email}:{client_ip}", 4, 600, db=db)
    auth.enforce_rate_limit(f"otp-email-network-day:{email}:{client_ip}", 8, 86400, db=db)
    auth.enforce_rate_limit(f"otp-email-day:{email}", 24, 86400, db=db)
    if not auth.is_wsu_email(email):
        raise HTTPException(403, "ZZU Thrift is Cougs-only. Use your @wsu.edu email.")
    if data.name and (data.terms_version != auth.TERMS_VERSION or not data.age_confirmed):
        raise HTTPException(403, "Confirm you are 18 or older and accept the current terms to register.")
    if data.name:
        ensure_own_name(data.name)
        ensure_allowed_text(data.name)

    user = db.query(User).filter(User.email == email).first()
    if user and (user.suspended_at or user.anonymized_at):
        return {"ok": True, "message": "If this address can sign in, a code will be sent."}
    if not user:
        if not data.name or not data.name.strip():
            # Login attempt for an account that doesn't exist yet.
            return {"ok": True, "message": "If this address can sign in, a code will be sent."}
        if "+" in email:
            # name+2@wsu.edu reaches the same mailbox, so it would be the same person again.
            raise HTTPException(400, "Use your main WSU email, without the + part.")
    # Everyone using the sign-up form counts, so the answer never tells who has an account.
    if data.name or not user.email_verified_at:
        _count_new_account_code(client_ip, db)
    if not user:
        # Signing up with an existing email just refreshes its code.
        user = User(email=email, name=data.name.strip())
        db.add(user)

    code = auth.issue_login_code(user)
    db.add(ProductEvent(name="code_requested"))  # Counted for the daily summary, not linked to anyone.
    db.commit()
    background_tasks.add_task(auth.send_code_email, email, code)

    resp = {"ok": True, "message": "If this address can sign in, a code will be sent."}
    if auth.DEBUG:
        resp["debug_code"] = code  # dev convenience; remove in production
    return resp


@router.post("/verify", response_model=schemas.TokenOut)
def verify(
    data: schemas.VerifyCodeIn,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    email = data.email.strip().lower()
    client_ip = auth.client_ip(request)
    auth.enforce_rate_limit(f"verify-ip:{client_ip}", 2 * CODES_PER_NETWORK, 600, db=db)
    auth.enforce_rate_limit(f"verify-email:{email}:{client_ip}", 8, 600, db=db)
    auth.enforce_rate_limit(f"verify-email-all:{email}", 40, 600, db=db)
    user = db.query(User).filter(User.email == email).first()
    if not user or not auth.check_login_code(user, data.code.strip()):
        if user:
            auth.count_failed_code(user, db)
        raise HTTPException(401, "That code is wrong or expired. Request a new one.")
    if user.suspended_at or user.anonymized_at:
        raise HTTPException(403, "This account is unavailable. Contact support.")
    changes = {
        User.login_code_hash: None,
        User.login_code_expires: None,
        User.login_code_attempts: 0,
        User.email_verified_at: utcnow(),
    }
    newly_accepted = not auth.eligible(user)
    first_time = user.email_verified_at is None
    if newly_accepted:
        if data.terms_version != auth.TERMS_VERSION or not data.age_confirmed:
            raise HTTPException(403, "Confirm you are 18 or older and accept the current terms to continue.")
        changes.update({
            User.terms_version: auth.TERMS_VERSION,
            User.terms_accepted_at: utcnow(),
            User.age_confirmed_at: utcnow(),
        })
    # Consume the exact OTP hash in one conditional UPDATE. A concurrent
    # verification request cannot reuse a code already consumed by another.
    consumed = db.query(User).filter(
        User.id == user.id,
        User.login_code_hash == user.login_code_hash,
        User.login_code_attempts < auth.MAX_CODE_ATTEMPTS,
        User.login_code_expires >= utcnow(),
        User.suspended_at.is_(None),
        User.anonymized_at.is_(None),
    ).update(
        changes,
        synchronize_session=False,
    )
    if consumed != 1:
        db.rollback()
        raise HTTPException(401, "That code is wrong or expired. Request a new one.")
    if newly_accepted:
        db.add(ConsentRecord(user_id=user.id, version=auth.TERMS_VERSION, method="checkbox_and_email_code"))
    if first_time:
        db.add(ProductEvent(name="signed_up"))
        background_tasks.add_task(site_alerts.signed_up)
    if user.is_admin:
        background_tasks.add_task(site_alerts.admin_signed_in)
    elif not first_time and not auth.knows_device(request, user):
        db.add(Notification(
            user_id=user.id, kind="security", title="Sign-in from a new device", url="/settings",
            body="Not you? Change your WSU password, then choose Sign out everywhere in Settings.",
        ))
        background_tasks.add_task(auth.send_new_device_email, user.email)
    token, refresh_token = auth.create_session(user, data.remember, db)
    db.commit()
    auth.set_refresh_cookie(response, refresh_token, data.remember, request, user)
    return {"token": token, "user": user}


@router.post("/refresh", response_model=schemas.TokenOut)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    auth.enforce_trusted_origin(request)
    presented = request.cookies.get("zzu_refresh", "")
    session = auth.session_from_refresh(presented, db)
    if not session:
        raise HTTPException(401, "Session expired. Sign in again.")
    user = db.get(User, session.user_id)
    if not auth.eligible(user):
        raise HTTPException(401, "Sign in again to confirm your eligibility and terms.")
    token, refresh_token = auth.rotate_session(session, user, presented)
    db.commit()
    auth.set_refresh_cookie(response, refresh_token, session.remember, request, user)
    return {"token": token, "user": user}


@router.post("/ws-ticket", response_model=schemas.WebSocketTicket)
def ws_ticket(
    request: Request,
    response: Response,
    grant: auth.AccessGrant = Depends(auth.get_access_grant),
):
    auth.enforce_trusted_origin(request)
    response.headers["Cache-Control"] = "no-store"
    return {"ticket": ws.issue_ticket(grant), "expires_in": ws.TICKET_TTL}


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    grant: auth.AccessGrant = Depends(auth.get_access_grant),
):
    auth.enforce_trusted_origin(request)
    session = db.get(AuthSession, grant.session_id)
    if session and session.user_id == grant.user_id:
        session.revoked = True
        db.commit()
        background_tasks.add_task(ws.manager.close_session, grant.user_id, grant.session_id)
    auth.clear_refresh_cookie(response, request)


@router.post("/logout-all", status_code=204)
def logout_all(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(auth.get_current_user),
):
    """End every session, for a lost phone or a shared computer left signed in."""
    auth.enforce_trusted_origin(request)
    ids = [row.id for row in db.query(AuthSession.id).filter_by(user_id=user.id, revoked=False)]
    db.query(AuthSession).filter_by(user_id=user.id).update({AuthSession.revoked: True}, synchronize_session=False)
    db.commit()
    for session_id in ids:
        background_tasks.add_task(ws.manager.close_session, user.id, session_id)
    auth.clear_refresh_cookie(response, request)


@router.get("/me", response_model=schemas.UserOut)
def me(user: User = Depends(auth.get_current_user)):
    return user
