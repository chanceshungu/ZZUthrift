"""Grant operations access: `python -m app.admin student@wsu.edu`."""

import argparse

from .database import SessionLocal
from .models import AuthSession, User


def run(email: str):
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email.strip().lower()).first()
        if not user:
            raise SystemExit("Account not found; the user must register first")
        user.is_admin = True
        # Admin sign-ins are shorter, so start with a new one.
        db.query(AuthSession).filter_by(user_id=user.id).update({AuthSession.revoked: True})
        db.commit()
        print(f"granted operations access to {user.email}. Sign in again to use it.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("email")
    run(parser.parse_args().email)
