import re

from fastapi import HTTPException

_PROHIBITED = {
    "ammunition",
    "fake id",
    "firearm",
    "gun",
    "marijuana",
    "nicotine",
    "stolen",
    "tobacco",
    "vape",
}


def ensure_allowed_text(*values: str | None) -> None:
    text = " ".join(value or "" for value in values).lower()
    for term in _PROHIBITED:
        if re.search(rf"\b{re.escape(term)}s?\b", text):
            raise HTTPException(
                422,
                "This content may involve an item that is not allowed on ZZU Thrift. "
                "Remove it or contact support if this is a mistake.",
            )
