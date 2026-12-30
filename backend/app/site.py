"""Serve the built marketplace and API on a single HTTPS origin."""

import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from . import auth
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

    # Vite hashes the route chunks on each build. Let browsers discover the
    # initial route while the smaller application shell is still downloading.
    chunks = {
        file.stem.split("-", 1)[0]: f"</assets/{file.name}>; rel=modulepreload; crossorigin"
        for file in (dist / "assets").glob("*.js")
    }

    @site.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        if auth.ENVIRONMENT == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), payment=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "font-src 'self'; "
            "img-src 'self' data: blob: https:; connect-src 'self' wss:; "
            "frame-src https://wsuadmin.maps.arcgis.com; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
        )
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.url.path.startswith("/assets/") and response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif response.headers.get("content-type", "").startswith("text/html"):
            response.headers["Cache-Control"] = "no-cache"
            path = request.url.path
            links = []
            if path == "/" or path.startswith("/category/"):
                routes = ("Home", "discovery", "telemetry")
            elif path.startswith("/listing/") and path.removeprefix("/listing/").isdigit():
                routes = ("ListingDetail", "discovery", "telemetry")
            elif path in {"/login", "/register"}:
                routes = ("Login", "telemetry")
            else:
                routes = ()
            links.extend(chunks[key] for key in routes if key in chunks)
            if links:
                response.headers["Link"] = ", ".join(links)
        return response

    site.mount("/api", api)
    # Compress only the public build. Keep authenticated API responses separate.
    files = MarketplaceFiles(directory=dist, html=True)
    site.mount("/", GZipMiddleware(files, minimum_size=1024, compresslevel=5))
    return site


def build_site() -> FastAPI:
    dist = os.getenv("FRONTEND_DIST", "../frontend/dist")
    if not (Path(dist) / "index.html").is_file():
        raise RuntimeError("Build the frontend using VITE_API_BASE=/api first")
    return create_site(Path(dist))
