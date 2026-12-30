import re
import unicodedata

from fastapi import HTTPException

_PROHIBITED = {
    "adderall",
    "ammo",
    "handgun",
    "juul",
    "pistol",
    "rifle",
    "shotgun",
    "xanax",
    "ammunition",
    "alcohol",
    "cannabis",
    "counterfeit",
    "exam answers",
    "explosive",
    "fake id",
    "firearm",
    "gun",
    "heroin",
    "cocaine",
    "fentanyl",
    "methamphetamine",
    "marijuana",
    "nicotine",
    "pirated textbook",
    "prescription drug",
    "prescription medication",
    "recalled product",
    "stolen",
    "tobacco",
    "vape",
}


# Everyday items that contain a banned word.
_HARMLESS = re.compile(
    r"\b((bubble|caulk|caulking|glue|heat|massage|nail|nerf|spray|squirt|staple|top|toy|water) guns?"
    r"|alcohol (free|inks?|markers?|pads?|wipes?)|rubbing alcohol|rifle paper)\b"
)
_SITE_ROLES = {"admin", "administrator", "helpdesk", "moderator", "official", "support"}


def _plain(text: str) -> str:
    """Undo lookalike letters, invisible characters and hyphens used to slip past a word check."""
    text = unicodedata.normalize("NFKC", text).casefold()
    return re.sub(r"[-_.\s]+", " ", "".join(c for c in text if unicodedata.category(c) != "Cf")).strip()


def ensure_own_name(name: str) -> None:
    """Nobody may look like the people who run the site, or they could ask students for sign-in codes."""
    plain = _plain(name)
    joined = plain.replace(" ", "")
    if joined.startswith("zzu") or "zzuthrift" in joined or _SITE_ROLES & set(re.findall(r"\w+", plain)):
        raise HTTPException(422, "Use your own name. This one looks like it belongs to the ZZU Thrift team.")


def ensure_allowed_text(*values: str | None) -> None:
    text = _HARMLESS.sub(" ", _plain(" ".join(value or "" for value in values)))
    for term in _PROHIBITED:
        if re.search(rf"\b{re.escape(term)}s?\b", text):
            raise HTTPException(
                422,
                "This content may involve an item that is not allowed on ZZU Thrift. "
                "Remove it or contact support if this is a mistake.",
            )
