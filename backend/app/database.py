"""Database setup.

SQLite for v1 (zero-config, perfect for a small team shipping fast).
SQLAlchemy is the abstraction layer, so moving to Postgres + pgvector later
(for semantic search / recommendations) is a connection-string change, not
a rewrite: set DATABASE_URL=postgresql+psycopg://... and run migrations.
"""

import os

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./zzu_thrift.db")

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
# Timestamps are stored without a zone and read back as UTC.
if DATABASE_URL.startswith("postgresql"):
    # Give up on a stuck query or lock instead of holding every request open.
    connect_args["options"] = "-c timezone=UTC -c statement_timeout=30000 -c lock_timeout=10000"
    connect_args["connect_timeout"] = 10
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
