"""Give the website its own database login, which can't drop tables or rewrite history.

The owner's login comes from the host and is only used to update the tables at startup.
"""

import hashlib
import hmac
import logging

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError

from .database import Base, driver_url
from .models import ConsentRecord, ModerationAction

logger = logging.getLogger(__name__)
LOGIN = "zzu_app"
ADD_ONLY = {ModerationAction.__tablename__, ConsentRecord.__tablename__}


def prepare(owner_url: str) -> str | None:
    """Create or refresh the login and return its address, or None if the host doesn't allow it."""
    owner = make_url(driver_url(owner_url))
    # Always the same for one owner password, so the version still running during a deploy keeps working.
    password = hmac.new((owner.password or "").encode(), LOGIN.encode(), hashlib.sha256).hexdigest()
    limited = owner.set(username=LOGIN, password=password)
    engine = create_engine(owner)
    check = create_engine(limited)
    try:
        with engine.begin() as db:
            exists = db.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :name"), {"name": LOGIN})
            db.execute(text(f"{'ALTER' if exists else 'CREATE'} ROLE {LOGIN} LOGIN PASSWORD '{password}'"))
            db.execute(text(f"GRANT USAGE ON SCHEMA public TO {LOGIN}"))
            db.execute(text(f"REVOKE ALL ON ALL TABLES IN SCHEMA public FROM {LOGIN}"))
            for table in Base.metadata.tables:
                rights = "SELECT, INSERT" if table in ADD_ONLY else "SELECT, INSERT, UPDATE, DELETE"
                db.execute(text(f"GRANT {rights} ON {table} TO {LOGIN}"))
            db.execute(text(f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {LOGIN}"))
        with check.connect() as db:
            db.execute(text("SELECT 1 FROM users LIMIT 1"))
    except SQLAlchemyError as exc:
        # Never log the message. It can repeat the statement, which holds the password.
        logger.error("Could not set up the limited database login (%s). Using the owner's.", type(exc).__name__)
        return None
    finally:
        engine.dispose()
        check.dispose()
    return limited.render_as_string(hide_password=False)
