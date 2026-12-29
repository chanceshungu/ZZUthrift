"""Single-service production entry point. The private demo has a separate launcher."""

import logging
import os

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
    # Migrating here keeps the old version running if a migration fails. Run one instance only.
    command.upgrade(Config("alembic.ini"), "head")
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s %(message)s", force=True)
    logging.getLogger("app").setLevel(logging.INFO)
    uvicorn.run(site, host="0.0.0.0", port=int(os.getenv("PORT", "10000")), access_log=False)


if __name__ == "__main__":
    main()
