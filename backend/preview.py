"""Owner-only Cloud preview with isolated sample data and no external mail."""

import os
import secrets
from pathlib import Path

import uvicorn


def main():
    host = os.environ.get("CODEX_PREVIEW_HOST", "")
    if not host.endswith("--preview.chatgpt.site") or os.getenv("ENVIRONMENT") == "production":
        raise RuntimeError("Only run the demo inside the private Cloud preview")
    root = Path(__file__).resolve().parent / ".preview"
    root.mkdir(mode=0o700, exist_ok=True)
    key = root / "signing-key"
    if not key.exists():
        key.write_text(secrets.token_hex(32))
    os.environ.pop("SMTP_HOST", None)
    os.environ.update(
        ENVIRONMENT="development",
        ZZU_DEBUG="true",
        EMAIL_PROVIDER="smtp",
        EMAIL_NOTIFICATIONS="off",
        JWT_SECRET=key.read_text(),
        AUTO_CREATE_SCHEMA="true",
        CORS_ORIGINS=f"https://{host}",
        STORAGE_BACKEND="local",
        UPLOAD_DIR=str(root / "uploads"),
        DATABASE_URL=f"sqlite:///{root / 'demo.sqlite'}",
        FRONTEND_DIST="../frontend/dist-demo",
    )
    from app.seed import run
    from app.site import build_site

    run()
    uvicorn.run(build_site(), host="0.0.0.0", port=3000, access_log=False)


if __name__ == "__main__":
    main()
