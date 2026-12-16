# ZZU Thrift

Buy, sell, and trade with WSU students.

ZZU Thrift is a campus marketplace for clothes, textbooks, technology, furniture, dorm items, and other student essentials. Accounts require a WSU email address.

## Features

- Create sale, trade, and free listings
- Search and filter the marketplace
- Save listings and searches
- Message buyers and sellers
- Make offers and arrange campus meetups
- Post wanted items
- Rate completed exchanges

## One codebase

Use **main** for all new development. This repository joins the original hackathon
project and the later marketplace. Both commit histories are preserved. Use
`git show 291d8b7:README.md` to read the original project story and
`git show 8bb0629:README.md` to see the pre-merge FastAPI release.

- **Frontend** — React and Vite. Campus photos rotate on the home page. Use the
  arrow on any listing photo to preview its description. The carousel starts
  paused when the device requests reduced motion.
- **API** — FastAPI, SQLAlchemy and WebSockets. Use SQLite locally and PostgreSQL
  with Alembic in production. One WSU email code flow handles registration and
  sign-in. Express, MongoDB and Magic credentials are unnecessary.
- **Discovery** — Search ranks title and description matches with V1's 60/40
  weighting and expands common campus synonyms locally. Search works without
  sending queries or listings to V1's optional external embedding service.
- **V1 links** — Search links, `/create` and `/profile` open the equivalent
  current pages. Old conversation links go to the inbox. MongoDB edit links
  go to the seller dashboard.

### Upgrading

The merge combines code and history. It does not import MongoDB accounts,
messages, images or listings. Back up any V1 database separately. Users must
verify their email in this version. Never reuse V1 tokens or assume a MongoDB
ID identifies an SQL record.

For an existing Alembic-managed SQL installation, back up the database, run
`alembic upgrade head` from `backend` before deploying the new app, then check
`alembic current` for `20261216_0007`. This adds Furniture and Poor to the
PostgreSQL catalog. For new PostgreSQL databases use a direct
`postgresql+psycopg://` connection that accepts UTC session options. Verify
the rights to campus photos and university marks before public distribution.

## Open the project

Clone the **main** branch from this repository's **Code** menu. In Visual Studio
Code, open the directory containing both `frontend` and `backend`. Existing
contributors should verify `git remote -v` points to the combined repository
before pulling. Keep any uncommitted work from V1 in its original checkout.

VS Code includes a committed `.vscode/launch.json` for the FastAPI debugger
and `.vscode/tasks.json` with frontend startup and backend/frontend check
tasks. The tasks do not install anything automatically. After installing your
dependencies **on your own computer**, press **F5** and choose **ZZU API:
FastAPI (local)** to run the backend, then open **Terminal → Run Task → ZZU:
frontend dev server** to run the React site. Open http://localhost:5173.

If Python cannot find `uvicorn` or Node cannot find `vite`, follow the
local dependency setup instructions below; nothing is installed by downloading
the repository.

## Run locally

You need Python 3.12–3.14 and Node.js 20.19 or newer.

### Start the API

Open a terminal in the project folder:

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -e ".[dev]"
.venv\Scripts\python -m app.seed
$env:ZZU_DEBUG="true"
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

The seed command is optional and only needs to run once.

### Start the website

Open a second terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Local sign-in

Register with any test address ending in `@wsu.edu`. When local development mode is enabled, the six-digit sign-in code appears on the page. Use only test accounts in this mode.

Always use the newest code. Requesting another code replaces the previous one.

## Tests

Backend:

```powershell
cd backend
.venv\Scripts\python -m pytest
```

Frontend:

```powershell
cd frontend
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

### Check the checkout before sharing or deploying

Once you have installed the dependencies on **your own computer**, you can run
all standard local checks in one PowerShell command from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/check-local.ps1
```

Add `-E2E` to run Playwright end-to-end tests as well, if the required browsers
are already installed. The verification script **never installs dependencies**.
If a check fails, its command exits with an error.

The browser suite uses API fixtures. Before deploying, run a separate live
test with two accounts, an upload, a saved item, a conversation and a trade.
Run the API tests against a disposable database only.

## Private preview

The owner-only Cloud preview uses eight sample listings and a separate SQLite
database under `backend/.preview/`. Select **Try a demo account**, choose Avery
or Jordan, then select **Get demo code** and **Sign in**. Open the inbox to see
their existing conversation. No mail leaves the preview. Use only fictional
data, including photos. This sandbox is not a permanent backup.

The preview launcher requires the authenticated Cloud preview host and the
separate build below. It is excluded from the production container.

```sh
cd frontend
VITE_API_BASE=/api VITE_DEMO=true npm run build -- --outDir dist-demo
```

## Hosted deployment

The [Render setup guide](docs/hosting.md) covers the single-service Docker build,
database, image bucket, email verification and checks before inviting students.
The root Dockerfile builds the production UI with demo mode disabled and mounts
FastAPI at `/api`. The standalone backend and frontend still work independently.

## Production

The local setup is intended for development. A production deployment needs hosted database and file storage, a secure JWT secret, email delivery, and `ZZU_DEBUG=false`.

Review [SECURITY.md](SECURITY.md) before deploying.
