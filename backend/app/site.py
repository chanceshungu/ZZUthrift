"""Serve the built marketplace and API on a single HTTPS origin."""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from .main import app as api
from .main import lifespan


class MarketplaceFiles(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            # Client-side routes need index.html, missing assets still need a 404.
            if exc.status_code != 404 or Path(path).suffix or path.startswith("."):
                raise
            return await super().get_response("index.html", scope)


def create_site(dist: Path) -> FastAPI:
    site = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @site.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' "
            "https://fonts.googleapis.com; font-src https://fonts.gstatic.com; "
            "img-src 'self' data: blob: https:; connect-src 'self' wss:; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
        )
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    site.mount("/api", api)
    site.mount("/", MarketplaceFiles(directory=dist, html=True))
    return site


def build_site() -> FastAPI:
    dist = os.getenv("FRONTEND_DIST", "../frontend/dist")
    if not (Path(dist) / "index.html").is_file():
        raise RuntimeError("Build the frontend using VITE_API_BASE=/api first")
    return create_site(Path(dist))
