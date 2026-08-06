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

## Run locally

You need Python 3.12 or newer and Node.js 20.19 or newer.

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

## Production

The local setup is intended for development. A production deployment needs hosted database and file storage, a secure JWT secret, email delivery, and `DEBUG=false`.

Review [SECURITY.md](SECURITY.md) before deploying.
