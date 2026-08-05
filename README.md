# ZZU Thrift 🐾

**Coug to Coug, closet to closet.** A student-to-student marketplace exclusive
to Washington State University — buy, sell, trade, and give away clothes,
textbooks, tech, and dorm essentials within a trusted campus community.

## Stack (and why)

| Layer    | Choice                       | Why                                                                                                             |
| -------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Backend  | **Python + FastAPI**         | Fast to ship, auto-generated API docs, and Python is the strongest ecosystem for the AI features on the roadmap (embeddings, recommendations, fraud detection). |
| Database | **SQLite via SQLAlchemy 2**  | Zero-config for dev. SQLAlchemy means moving to **Postgres + pgvector** for semantic search is a connection-string change, not a rewrite. |
| Auth     | **Passwordless one-time codes + JWT** | Only `@wsu.edu` emails can register. No passwords stored, ever.                                          |
| Frontend | **React + Vite**             | Small, fast, everywhere-hireable. Plain CSS design system with WSU crimson/gray branding.                        |

## Quick start

Use Python 3.13 for deployment (Python 3.12–3.14 is supported) and Node 20.19+.
The repository's `.python-version` selects Python 3.13 in compatible version
managers.

**Terminal 1 — API:**

```bash
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"
.venv\Scripts\python -m app.seed          # optional: demo Cougs + listings
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

**Terminal 2 — Web app:**

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. API docs live at http://localhost:8000/docs.

For an operations account, register normally and then run
`.venv\Scripts\python -m app.admin your.name@wsu.edu`. Schedule
`.venv\Scripts\python -m app.cleanup` daily to remove abandoned uploads.

On macOS/Linux, replace `.venv\Scripts\python` with `.venv/bin/python`.

### Backend quality checks

The backend's dependencies and tool settings live in `backend/pyproject.toml`.
Before committing backend work, run:

```bash
cd backend
.venv\Scripts\python -m ruff format --check app tests alembic
.venv\Scripts\python -m ruff check app tests alembic
.venv\Scripts\python -m pytest
cd ..\frontend
npm test
npm run build
npm run test:e2e
```

### Logging in (dev mode)

With no SMTP server configured, the 6-digit login code is **printed in the API
console** and shown in the UI (`DEBUG=true` is the default). Try registering
with any `@wsu.edu` address, or log in as a seeded user like
`avery.chen@wsu.edu`.

To send real email, set env vars: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASSWORD`, `SMTP_FROM`, and set `DEBUG=false`.

### Other env vars

| Var                    | Default                     | Purpose                              |
| ---------------------- | --------------------------- | ------------------------------------ |
| `DATABASE_URL`         | `sqlite:///./zzu_thrift.db` | Swap in Postgres when you outgrow SQLite |
| `JWT_SECRET`           | dev value                   | **Change in production**             |
| `ENVIRONMENT`          | `development`               | Set to `production` to enforce safe configuration |
| `MAX_CODE_ATTEMPTS`    | `5`                         | Failed OTP attempts before the code is invalidated |
| `REFRESH_COOKIE_SAMESITE` | `lax`                    | Use `none` only when web/API are on different sites (production cookies are Secure) |
| `ALLOWED_EMAIL_DOMAIN` | `wsu.edu`                   | The campus gate                      |
| `CORS_ORIGINS`         | `http://localhost:5173`     | Comma-separated                      |
| `VITE_API_BASE`        | `http://localhost:8000`     | Frontend → API base URL              |
| `LISTING_EXPIRY_DAYS`  | `120`                       | Listings auto-archive after this (renewable) |
| `AUTO_CREATE_SCHEMA`   | `true`                      | Local convenience; set `false` when Alembic manages production |
| `STORAGE_BACKEND`      | local disk                  | Set `s3` (+ `S3_*` vars, `pip install boto3`) for S3/R2 images |
| `S3_BUCKET` / `S3_REGION` / `S3_ENDPOINT_URL` / `S3_PUBLIC_BASE_URL` | — | S3-compatible storage config (see `app/storage.py`) |

## Features

- **Listings** — create/edit/delete with title, description, category
  (clothes, textbooks, tech, dorm, other), price, up to 8 photos, type
  (Sell / Trade / Free), and status (Available / Sold / Traded).
- **Search & discovery** — keyword search with a synonym-expansion layer
  ("laptop" finds "MacBook"), structured condition/course/brand/price filters,
  price sorting, pagination, saved searches, and new-match alerts.
- **Live messaging** — buyer↔seller threads tied to a listing, unread
  badges, read receipts, pushed instantly over WebSockets (`/ws`), with a
  slow polling fallback if the socket drops.
- **Safe meetups** — one-tap chips in every conversation suggest busy
  campus spots (the CUB, Holland Library, Chinook…).
- **Favorites** — heart any listing, review them under Saved.
- **Wanted board** — reverse listings ("looking for a Chem 105 textbook")
  that auto-match new listings through the same synonym-aware search engine.
- **Listing lifecycle** — listings expire after a semester (`LISTING_EXPIRY_DAYS`)
  and lazy-archive; owners renew in one click or relist sold items.
- **Sold-to linking** — when marking sold/traded, the seller picks the buyer
  from people who messaged; that buyer alone can then rate the transaction.
- **Profiles & reputation** — bio, active listings, 1–5★ ratings, one per
  listing. If a buyer is confirmed, only they can rate; otherwise raters
  must at least have messaged about the listing.
- **WSU-only access** — `@wsu.edu` (and subdomain) emails only, verified by
  one-time code, rate-limited verification, short-lived access tokens, rotating
  refresh tokens, and revocable sessions.
- **Trust and safety** — prohibited-content screening, report and block tools,
  an admin review queue, safer image re-encoding, and soft deletion that preserves
  transaction evidence.
- **Offers and handoff** — offer/accept/decline/withdraw flows and two-sided
  completion confirmation before the buyer is linked to the transaction.
- **Operations** — privacy-conscious first-party funnel events and an admin summary.

## Architecture: ready for the AI phase

The v1 stays deliberately simple, but the seams for AI are already cut:

1. **Search is behind an interface.** Routes call `search().apply(...)`
   (`app/search.py`). To go semantic: embed `title + description`
   (sentence-transformers, or the Anthropic/OpenAI APIs), store vectors in
   pgvector/sqlite-vec, and register a new `Searcher`. Zero route changes.
2. **`Listing.ai_meta` JSON column** is reserved for computed fields —
   embedding ids, suggested prices, moderation flags — so early AI features
   don't need migrations.
3. **Clean signals for models.** Messages, ratings, and favorites are plain
   relational rows: ideal training/inference inputs for recommendations,
   fraud/scam detection, and pricing suggestions.
4. **Python everywhere on the backend** — whatever ML library you reach for
   next, it's a `pip install` away, in-process.

Suggested phase-2 order: semantic search → price suggestions at listing
creation → "similar items" recommendations → message-level scam detection.

## Project layout

```
backend/
  pyproject.toml       dependencies plus Ruff/pytest configuration
  app/
    main.py            FastAPI app, lifespan setup, CORS, and static /uploads
    database.py        engine/session (SQLite now, Postgres later)
    models.py          Users, Listings, Images, Favorites, Conversations, Messages, Ratings
    schemas.py         Pydantic request/response models
    auth.py            WSU email gate, one-time codes, JWT
    search.py          swappable search engine (keyword+synonyms+stopwords now, vectors later)
    storage.py         image storage: local disk or S3/R2 behind one interface
    ws.py              WebSocket endpoint + connection manager (live messages)
    seed.py            demo data (incl. a wanted post)
    migrate.py         dev-only column adds for existing SQLite DBs
    routers/           auth, listings (+uploads/favorites/renew/buyers), messages, users, wanted
frontend/
  src/
    api.js             fetch wrapper with bearer token
    auth.jsx           auth context
    styles.css         design system: light glass materials, single-family type
                       (SF/Inter), crimson #981E32 accent, WCAG AA contrast,
                       one shared easing for all motion, reduced-motion safe
    components/        ListingCard, pennant badges, ListingForm, stars
    realtime.js        WebSocket client (reconnect + subscriber pattern)
    pages/             Home, ListingDetail, Create/Edit, Login, Register,
                       Profile, Saved, Inbox, Conversation, Wanted, Legal
  public/brand/        wsu-mark.svg — REPLACE with your licensed WSU asset
                       (same filename); it feeds the masthead + favicon
  vercel.json          SPA rewrite for Vercel
  public/_redirects    SPA rewrite for Netlify
backend/tests/         isolated API smoke tests
backend/alembic/       versioned production database migrations
```

## Running with Docker (Postgres included)

```bash
docker compose up --build
docker compose exec api python -m app.seed   # demo data, once
```

Frontend at http://localhost:5173, API at http://localhost:8000, data in a
`postgres:16` container. The compose file doubles as a deployment reference:
point `DATABASE_URL` at a managed Postgres (Railway/Render/Neon/Supabase),
set `STORAGE_BACKEND=s3` with an R2/S3 bucket so images survive redeploys,
change `JWT_SECRET`, set `DEBUG=false`, and configure SMTP.

> **Database migrations:** For a new database, run `alembic upgrade head`.
> This repository's existing SQLite database predates Alembic but already
> matches the initial revision, so run `alembic stamp head` once to enroll it
> without rebuilding it. In deployment, set `AUTO_CREATE_SCHEMA=false` and
> run `alembic upgrade head` before starting the API.

> **Scaling note:** the WebSocket manager is in-process, which is exactly
> right for one backend instance. If you ever run multiple instances, put a
> Redis pub/sub behind `ConnectionManager` — the call sites don't change.

## Design system (v2)

The UI follows an Apple-style direction: minimalist single-family typography
(SF on Apple hardware, Inter elsewhere) with hierarchy from weight and
spacing; glass materials (`backdrop-filter` on the masthead, composer, and
badges); one easing curve shared by every transition so motion feels like one
continuous space; and WCAG AA throughout — audited contrast ratios (documented
at the top of `styles.css`), visible keyboard focus rings, a skip-to-content
link, 44px touch targets, and full `prefers-reduced-motion` support.

## A note on branding

The UI uses WSU's colors and campus vocabulary to feel at home in Pullman,
but ships no official WSU marks (no logo, no Butch artwork). If this becomes
a real product, talk to WSU's trademark licensing office before using
official marks or the "Cougars" wordmark commercially.

Go Cougs. 🌾

See `SECURITY.md` for the production checklist and the narrowly scoped current
React Router audit exception.
