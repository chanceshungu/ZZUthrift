"""Dev migration helper: `python -m app.migrate`

`create_all` makes new *tables* (wanted_posts) but never adds columns to
existing ones. For an existing dev SQLite DB, this adds the v1.1 columns
in place so you don't have to delete your data. Safe to run twice.

(For production Postgres, adopt Alembic before your first deploy. This
script is deliberately dumb and dev-only.)
"""

from sqlalchemy import text

from .database import engine
from .models import Base

ALTERS = [
    "ALTER TABLE users ADD COLUMN terms_version VARCHAR(32)",
    "ALTER TABLE users ADD COLUMN terms_accepted_at DATETIME",
    "ALTER TABLE users ADD COLUMN age_confirmed_at DATETIME",
    "ALTER TABLE users ADD COLUMN suspended_at DATETIME",
    "ALTER TABLE users ADD COLUMN anonymized_at DATETIME",
    "ALTER TABLE listings ADD COLUMN expires_at DATETIME",
    "ALTER TABLE listings ADD COLUMN sold_to_user_id INTEGER REFERENCES users(id)",
    "ALTER TABLE users ADD COLUMN login_code_attempts INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN major VARCHAR(120)",
    "ALTER TABLE users ADD COLUMN school_year VARCHAR(40)",
    "ALTER TABLE listings ADD COLUMN condition VARCHAR(20)",
    "ALTER TABLE listings ADD COLUMN size VARCHAR(40)",
    "ALTER TABLE listings ADD COLUMN course_code VARCHAR(40)",
    "ALTER TABLE listings ADD COLUMN isbn VARCHAR(20)",
    "ALTER TABLE listings ADD COLUMN brand VARCHAR(80)",
    "ALTER TABLE listings ADD COLUMN pickup_area VARCHAR(120)",
    "ALTER TABLE listings ADD COLUMN negotiable BOOLEAN NOT NULL DEFAULT 0",
    "ALTER TABLE listings ADD COLUMN deleted_at DATETIME",
    "ALTER TABLE offers ADD COLUMN last_offered_by VARCHAR(10) NOT NULL DEFAULT 'buyer'",
    "ALTER TABLE offers ADD COLUMN counter_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN avatar_visibility VARCHAR(10) NOT NULL DEFAULT 'public'",
    "ALTER TABLE users ADD COLUMN bio_visibility VARCHAR(10) NOT NULL DEFAULT 'public'",
    "ALTER TABLE users ADD COLUMN major_visibility VARCHAR(10) NOT NULL DEFAULT 'public'",
    "ALTER TABLE users ADD COLUMN school_year_visibility VARCHAR(10) NOT NULL DEFAULT 'public'",
    "ALTER TABLE users ADD COLUMN notify_messages BOOLEAN NOT NULL DEFAULT 1",
    "ALTER TABLE users ADD COLUMN notify_offers BOOLEAN NOT NULL DEFAULT 1",
    "ALTER TABLE users ADD COLUMN notify_reviews BOOLEAN NOT NULL DEFAULT 1",
    "ALTER TABLE users ADD COLUMN notify_saved_searches BOOLEAN NOT NULL DEFAULT 1",
    "ALTER TABLE users ADD COLUMN notify_browser BOOLEAN NOT NULL DEFAULT 1",
    "ALTER TABLE ratings ADD COLUMN communication INTEGER",
    "ALTER TABLE ratings ADD COLUMN accuracy INTEGER",
    "ALTER TABLE ratings ADD COLUMN reliability INTEGER",
    "ALTER TABLE offers ADD COLUMN expires_at DATETIME",
    "CREATE INDEX IF NOT EXISTS ix_offers_expires_at ON offers (expires_at)",
    "ALTER TABLE messages ADD COLUMN client_id VARCHAR(36)",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_sender_client ON messages (sender_id, client_id)",
    "ALTER TABLE auth_sessions ADD COLUMN previous_token_hash VARCHAR(64)",
    "CREATE INDEX IF NOT EXISTS ix_auth_sessions_previous_token_hash ON auth_sessions (previous_token_hash)",
    "ALTER TABLE auth_sessions ADD COLUMN remember BOOLEAN NOT NULL DEFAULT 1",
    "ALTER TABLE auth_sessions ADD COLUMN confirmed_at DATETIME",
]


def run():
    Base.metadata.create_all(bind=engine)  # new tables (wanted_posts)
    with engine.connect() as conn:
        for stmt in ALTERS:
            try:
                conn.execute(text(stmt))
                conn.commit()
                print(f"applied: {stmt}")
            except Exception:
                label = stmt.split("ADD COLUMN", 1)[1].split()[0] if "ADD COLUMN" in stmt else stmt
                print(f"skipped (exists): {label}")
    print("done")


if __name__ == "__main__":
    run()
