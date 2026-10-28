# ZZU Thrift

Buy, sell, and trade with WSU students.

ZZU Thrift is a campus marketplace for clothes, textbooks, technology, dorm items, and other student essentials. Accounts require a WSU email address.

## Features

- Create sale, trade, and free listings
- Search and filter the marketplace
- Save listings and searches
- Message buyers and sellers
- Make offers and arrange campus meetups
- Post wanted items
- Rate completed exchanges

## Built with

- React and Vite
- Python and FastAPI
- SQLite and SQLAlchemy
- WebSockets for live messaging

## Open the latest code in Visual Studio Code

The most recent security work is committed to GitHub on the
`security-hardening-remaining-2026-10-27` branch. Until the security PR is
reviewed and merged, **downloading the default `main` branch will omit those
latest changes**.

**Using Git on Windows (PowerShell):**

```powershell
git clone https://github.com/chanceshungu/ZZUthrfit.2.git
cd ZZUthrfit.2
git switch security-hardening-remaining-2026-10-27
code .
```

The repository is private, so sign in to GitHub when prompted. If you already
cloned it, run `git fetch origin` and then
`git switch security-hardening-remaining-2026-10-27` (or
`git pull --ff-only` if you are already on that branch).

**Without Git:** Open the [security branch on GitHub](https://github.com/chanceshungu/ZZUthrfit.2/tree/security-hardening-remaining-2026-10-27), select **Code → Download ZIP**, extract it, then open the extracted folder with **File → Open Folder** in VS Code. ZIP downloads omit Git history; Git clone is recommended.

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
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Local sign-in

Register with any test address ending in `@wsu.edu`. When local development mode is enabled, the six digit sign-in code appears on the page and in the API terminal.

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

**GitHub status:** All work is committed on the security branch and visible
in [pull request #4](https://github.com/chanceshungu/ZZUthrfit.2/pull/4).
No merge into `main` or automatic production deployment is part of the local
setup. The repository's minimal CI syntax checks pass; these do **not**
replace backend, frontend, and migration integration tests.

## Production

The local setup is intended for development. A production deployment needs hosted database and file storage, a secure JWT secret, email delivery, and `ZZU_DEBUG=false`.

Review [SECURITY.md](SECURITY.md) before deploying.
