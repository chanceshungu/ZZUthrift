"""ZZU Thrift API for the WSU student marketplace.

Run (from backend/):
    pip install -r requirements.txt
    uvicorn app.main:app --reload --port 8000

Interactive API docs at http://localhost:8000/docs
"""

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from . import auth, ws
from .database import Base, engine
from .routers import auth_routes, listings, messages, safety, users, wanted


def _enabled(name: str, default: str = "true") -> bool:
    return os.getenv(name, default).lower() in {"1", "true", "yes", "on"}


upload_dir = Path(os.getenv("UPLOAD_DIR", "uploads"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize local resources without doing work during module import."""
    upload_dir.mkdir(parents=True, exist_ok=True)
    auth.validate_production_config()
    auto_create = _enabled(
        "AUTO_CREATE_SCHEMA", "false" if auth.ENVIRONMENT == "production" else "true"
    )
    if auth.ENVIRONMENT == "production" and auto_create:
        raise RuntimeError("AUTO_CREATE_SCHEMA must be false in production; run migrations")
    if auto_create:
        Base.metadata.create_all(bind=engine)
    yield



app = FastAPI(title="ZZU Thrift API", version="1.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def api_security_headers(request: Request, call_next):
    """Protect the standalone API as well as the single-origin deployment."""
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'"
    response.headers["Cache-Control"] = "no-store"
    return response


app.include_router(auth_routes.router)
app.include_router(listings.router)
app.include_router(messages.router)
app.include_router(users.router)
app.include_router(wanted.router)
app.include_router(safety.router)
app.include_router(ws.router)

app.mount(
    "/uploads",
    StaticFiles(directory=upload_dir, check_dir=False),
    name="uploads",
)


@app.get("/")
def health():
    return {"app": "ZZU Thrift", "status": "ok", "go": "Cougs"}


@app.get("/ready")
def readiness():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(503, "Database unavailable") from exc
    return {"status": "ready"}
