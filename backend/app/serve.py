"""Single-service production entry point. The private demo has a separate launcher."""

import logging
import os
import sys

import uvicorn
from alembic.config import Config

from alembic import command


def main():
    if os.getenv("ENVIRONMENT") != "production":
        raise RuntimeError("This server requires production settings")
    if not os.getenv("CORS_ORIGINS") and os.getenv("RENDER_EXTERNAL_URL"):
        os.environ["CORS_ORIGINS"] = os.environ["RENDER_EXTERNAL_URL"].rstrip("/")

    from . import errors

    errors.start()
    from .auth import validate_production_config
    from .site import build_site

    validate_production_config()
    site = build_site()
    if not os.getenv("DATABASE_READY"):
        # Migrating here keeps the old version running if a migration fails. Run one instance only.
        command.upgrade(Config("alembic.ini"), "head")
        from .database_login import prepare

        if limited := prepare(os.environ["DATABASE_URL"]):
            # Start over in place, so the running website never holds the owner's login.
            os.environ.update(DATABASE_URL=limited, DATABASE_READY="true")
            os.execv(sys.executable, [sys.executable, "-m", "app.serve"])
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s %(message)s", force=True)
    logging.getLogger("app").setLevel(logging.INFO)
    uvicorn.run(site, host="0.0.0.0", port=int(os.getenv("PORT", "10000")), access_log=False)


if __name__ == "__main__":
    main()
