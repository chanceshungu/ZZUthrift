"""Slow down anyone reading listings, posts or profiles faster than a person can."""

from collections import Counter
from time import monotonic

from fastapi import Depends, HTTPException, Request

from . import auth
from .models import User

PER_MEMBER = 180  # Requests a minute.
PER_NETWORK = 300  # Signed-out visitors on campus Wi-Fi can share one address.

# shortcut: counted in memory, since the site runs one process. Share the counts before adding another.
_counts: Counter[str] = Counter()
_started = 0.0


def reset() -> None:
    global _started
    _counts.clear()
    _started = monotonic()


async def limit_browsing(request: Request, viewer: User | None = Depends(auth.get_optional_user)) -> None:
    if monotonic() - _started >= 60:
        reset()
    key, limit = (f"user:{viewer.id}", PER_MEMBER) if viewer else (auth.client_ip(request), PER_NETWORK)
    _counts[key] += 1
    if _counts[key] > limit:
        raise HTTPException(429, "You're going very fast. Please wait a minute and try again.")
