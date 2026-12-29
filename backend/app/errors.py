"""Tell Sentry what broke, without saying who it happened to.

Sentry gets the kind of error, the lines of code and the route pattern. The full message
stays in our own log, under the same reference. Only what `_clean` picks is ever sent.
"""

import os
import re
from datetime import UTC, datetime

import sentry_sdk
from sentry_sdk.integrations.atexit import AtexitIntegration
from sentry_sdk.integrations.dedupe import DedupeIntegration
from sentry_sdk.integrations.excepthook import ExcepthookIntegration
from sentry_sdk.integrations.logging import LoggingIntegration
from sentry_sdk.integrations.threading import ThreadingIntegration

# Keeps one bad day from using up the free plan's 5,000 errors a month.
DAILY_LIMIT = 150
_today: list = [None, 0]

EVENT = ("event_id", "timestamp", "level", "platform", "environment", "release", "logger", "fingerprint")
FRAME = (
    "filename", "function", "module", "lineno", "colno", "pre_context", "context_line", "post_context", "in_app"
)
# Quoted text, email addresses and long numbers can come from what someone typed.
PRIVATE = re.compile(r'"[^"]*"|\S+@[\w.-]*\w|\d{4,}')


def _clean(event: dict, _hint: dict) -> dict | None:
    today = datetime.now(UTC).date()
    if _today[0] != today:
        _today[:] = [today, 0]
    if _today[1] >= DAILY_LIMIT:
        return None
    _today[1] += 1

    kept = {key: event[key] for key in EVENT if event.get(key)}
    details = event.get("extra") or {}
    from_browser = details.get("source") == "browser"
    kept["tags"] = {key: details[key] for key in ("source", "reference", "route") if key in details}
    if message := (event.get("logentry") or {}).get("message"):
        kept["logentry"] = {"message": message}  # The wording in our code, not the details filled in.
    if errors := (event.get("exception") or {}).get("values"):
        kept["exception"] = {"values": [
            {"type": error.get("type"), "module": error.get("module")}
            | ({"value": error["value"]} if from_browser else {})
            | {"stacktrace": {"frames": [
                {key: frame[key] for key in FRAME if key in frame}
                for frame in (error.get("stacktrace") or {}).get("frames", [])
            ]}}
            for error in errors
        ]}
    return kept


def start(**options) -> None:
    if not os.getenv("SENTRY_DSN"):
        return
    sentry_sdk.init(
        dsn=os.environ["SENTRY_DSN"],
        environment=os.getenv("ENVIRONMENT", "development"),
        release=os.getenv("RENDER_GIT_COMMIT"),
        before_send=_clean,
        default_integrations=False,
        auto_enabling_integrations=False,
        integrations=[
            LoggingIntegration(level=None),  # Every logger.error and logger.exception is reported.
            AtexitIntegration(), DedupeIntegration(), ExcepthookIntegration(), ThreadingIntegration(),
        ],
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        max_breadcrumbs=0,
        auto_session_tracking=False,
        send_client_reports=False,
        **options,
    )


def report_browser_crash(name: str, message: str, page: str, places: list[str]) -> None:
    message = PRIVATE.sub("[…]", message)
    frames = []
    for place in reversed(places):
        filename, line, column = place.rsplit(":", 2)
        frames.append({"filename": filename, "lineno": int(line), "colno": int(column), "in_app": True})
    sentry_sdk.capture_event({
        "level": "error",
        "platform": "javascript",
        "fingerprint": ["browser", name, message],
        "extra": {"source": "browser", "route": page},
        "exception": {"values": [{"type": name, "value": message, "stacktrace": {"frames": frames}}]},
    })
