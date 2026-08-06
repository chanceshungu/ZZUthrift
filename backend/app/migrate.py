"""Dev migration helper: `python -m app.migrate`

`create_all` makes new *tables* (wanted_posts) but never adds columns to
existing ones. For an existing dev SQLite DB, this adds the v1.1 columns
in place so you don't have to delete your data. Safe to run twice.

(For production Postgres, adopt Alembic before your first deploy. This
script is deliberately dumb and dev-only.)
"""

from sqlalchemy import text

from .database import Base, engine

ALTERS = [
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
                print(f"skipped (exists): {stmt.split('ADD COLUMN')[1].split()[0]}")
    print("done")


if __name__ == "__main__":
    run()
