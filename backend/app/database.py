"""Database setup.

SQLite for v1 (zero-config, perfect for a small team shipping fast).
SQLAlchemy is the abstraction layer, so moving to Postgres + pgvector later
(for semantic search / recommendations) is a connection-string change, not
a rewrite: set DATABASE_URL=postgresql+psycopg://... and run migrations.
"""

import asyncio
import os

import anyio
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker


def driver_url(url: str) -> str:
    """Hosts hand out postgresql:// addresses, which SQLAlchemy opens with a driver we don't install."""
    return url.replace("postgresql://", "postgresql+psycopg://", 1)


DATABASE_URL = driver_url(os.getenv("DATABASE_URL", "sqlite:///./zzu_thrift.db"))

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
# Timestamps are stored without a zone and read back as UTC.
if DATABASE_URL.startswith("postgresql"):
    # Give up on a stuck query or lock instead of holding every request open.
    connect_args["options"] = "-c timezone=UTC -c statement_timeout=30000 -c lock_timeout=10000"
    connect_args["connect_timeout"] = 10
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True, pool_size=15, max_overflow=10)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


# Fewer than the pool allows, so a request never blocks a worker thread waiting for a
# connection that another request needs that same thread to give back.
_sessions = asyncio.Semaphore(15)


async def get_db():
    async with _sessions:
        db = SessionLocal()
        try:
            yield db
        finally:
            with anyio.CancelScope(shield=True):  # Return the connection even if the visitor left.
                await run_in_threadpool(db.close)
