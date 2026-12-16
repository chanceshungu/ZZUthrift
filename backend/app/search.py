"""Campus synonyms and V1's title/description weighting, evaluated in SQL."""

from sqlalchemy import case, or_
from sqlalchemy.orm import Query

from .models import Listing

# Lightweight campus-marketplace synonym map. Extend freely.
SYNONYMS: dict[str, list[str]] = {
    "laptop": ["macbook", "chromebook", "notebook", "thinkpad"],
    "couch": ["futon", "sofa", "loveseat"],
    "fridge": ["refrigerator", "minifridge", "mini-fridge"],
    "bike": ["bicycle", "cycle"],
    "calculator": ["ti-84", "ti84", "ti-nspire"],
    "book": ["textbook"],
    "textbook": ["book"],
    "jacket": ["coat", "parka", "windbreaker"],
    "hoodie": ["sweatshirt", "crewneck"],
    "monitor": ["display", "screen"],
    "desk": ["table"],
    "phone": ["iphone", "pixel", "galaxy"],
    "headphones": ["earbuds", "airpods", "earphones"],
    "microwave": ["micro"],
    "lamp": ["light"],
    "shoes": ["sneakers", "boots", "cleats"],
}


# Bidirectional lookup: searching "notebook" also finds "laptop" and friends.
_EXPANDED: dict[str, set[str]] = {}
for _key, _vals in SYNONYMS.items():
    group = {_key, *_vals}
    for _term in group:
        _EXPANDED.setdefault(_term, set()).update(group)


# Keep category expansion one-way. A search for a chair should not return sofas.
_EXPANDED["furniture"] = {"furniture", "sofa", "couch", "futon", "desk", "chair", "dresser", "bookshelf"}

# Filler words that would otherwise %like%-match half the marketplace.
STOPWORDS = {
    "the",
    "and",
    "for",
    "with",
    "any",
    "looking",
    "want",
    "wanted",
    "need",
    "needed",
    "iso",
    "have",
    "has",
    "good",
    "great",
    "new",
    "used",
    "cheap",
    "free",
    "sale",
    "buy",
    "sell",
    "trade",
    "please",
    "some",
    "something",
}


class KeywordSearcher:
    """v1 engine: expanded keyword matching over title + description."""

    def expand(self, q: str) -> list[str]:
        terms = [t for t in q.lower().split() if len(t) > 2 and t not in STOPWORDS]
        expanded = set(terms)
        for t in terms:
            expanded.update(_EXPANDED.get(t, set()))
        return list(expanded)

    def apply(self, query: Query, q: str, *, rank: bool = False) -> Query:
        # Keep filters, visibility checks and pagination in one database query.
        words = list(dict.fromkeys(
            t for t in q.lower().split() if len(t) > 2 and t not in STOPWORDS
        ))[:12]
        if not words:
            words = [q.strip().lower()] if q.strip() else []
        if not words:
            return query

        clauses = []
        score = 0
        for word in words:
            terms = _EXPANDED.get(word, {word})
            for field, weight in ((Listing.title, 6), (Listing.description, 4)):
                match = or_(*(field.icontains(t, autoescape=True) for t in sorted(terms)))
                clauses.append(match)
                if rank:
                    exact = field.icontains(word, autoescape=True)
                    score += case((exact, weight * 2), (match, weight), else_=0)
        query = query.filter(or_(*clauses))
        return query.order_by(score.desc()) if rank else query


_engine = KeywordSearcher()


def search() -> KeywordSearcher:
    """Single place to swap in a semantic engine later."""
    return _engine
