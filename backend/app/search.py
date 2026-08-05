"""Search & discovery.

v1 strategy: normalized keyword match with a small synonym expansion layer
so "laptop" also finds "MacBook", "couch" finds "futon", etc. It's not ML,
but it already understands *intent* better than raw LIKE.

Future AI path (drop-in, no API change): implement another `Searcher`
that embeds `title + description` (e.g. sentence-transformers or the
Anthropic/OpenAI embedding APIs), stores vectors in pgvector or sqlite-vec,
and ranks by cosine similarity. The router only calls `search().rank(...)`,
so swapping engines never touches route code.
"""

from sqlalchemy import or_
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

    def apply(self, query: Query, q: str) -> Query:
        terms = self.expand(q)
        if not terms:
            return query
        clauses = []
        for t in terms:
            like = f"%{t}%"
            clauses.append(Listing.title.ilike(like))
            clauses.append(Listing.description.ilike(like))
        return query.filter(or_(*clauses))


_engine = KeywordSearcher()


def search() -> KeywordSearcher:
    """Single place to swap in a semantic engine later."""
    return _engine
