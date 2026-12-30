"""ZZU Thrift API for the WSU student marketplace.

Run (from backend/):
    pip install -r requirements.txt
    uvicorn app.main:app --reload --port 8000

Interactive API docs at http://localhost:8000/docs
"""

import asyncio
import json
import logging
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from time import perf_counter

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from . import auth, cleanup, ws
from .database import Base, engine
from .routers import admin, auth_routes, listings, messages, safety, users, wanted


def _enabled(name: str, default: str = "true") -> bool:
    return os.getenv(name, default).lower() in {"1", "true", "yes", "on"}


logger = logging.getLogger(__name__)
# The largest photo allowed is 8 MB. Leave room for the form around it.
MAX_BODY_BYTES = 9 * 1024 * 1024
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
    daily = asyncio.create_task(cleanup.run_daily()) if _enabled("AUTO_CLEANUP", "false") else None
    yield
    if daily:
        daily.cancel()


app = FastAPI(
    title="ZZU Thrift API", version="1.2.0", lifespan=lifespan,
    # The guide to every endpoint is for development only.
    **({"docs_url": None, "redoc_url": None, "openapi_url": None} if auth.ENVIRONMENT == "production" else {}),
)

@app.middleware("http")
async def api_security_headers(request: Request, call_next):
    """Bound, trace and protect the standalone API as well as the single-origin deployment."""
    request_id = secrets.token_hex(8)
    started = perf_counter()
    length = request.headers.get("content-length", "0")
    if "chunked" in request.headers.get("transfer-encoding", "").lower():
        response = JSONResponse({"detail": "Send a Content-Length header."}, 411)
    elif not length.isdigit() or int(length) > MAX_BODY_BYTES:
        response = JSONResponse({"detail": "This upload is too large (8 MB max)."}, 413)
    else:
        try:
            response = await call_next(request)
        except Exception:
            route = getattr(request.scope.get("route"), "path", "unmatched")
            logger.exception("Request %s failed", request_id, extra={"reference": request_id, "route": route})
            response = JSONResponse({"detail": f"Something went wrong. Reference: {request_id}"}, 500)
    # Log the route pattern only. Real paths, queries, bodies and addresses can identify students.
    route = request.scope.get("route")
    logger.info(json.dumps({
        "event": "request", "id": request_id, "method": request.method,
        "route": getattr(route, "path", "unmatched"), "status": response.status_code,
        "ms": round((perf_counter() - started) * 1000),
    }))
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'"
    response.headers["Cache-Control"] = "no-store"
    return response


# Added last so it wraps every response, including the errors above.
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(IntegrityError)
def conflicting_write(request: Request, exc: IntegrityError):
    """Two identical requests at once: the database kept the first."""
    return JSONResponse({"detail": "This was already saved. Refresh to see it."}, 409)


app.include_router(auth_routes.router)
app.include_router(listings.router)
app.include_router(messages.router)
app.include_router(users.router)
app.include_router(wanted.router)
app.include_router(safety.router)
app.include_router(admin.router)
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
