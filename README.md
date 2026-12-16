# ZZU Thrift

Buy, sell, give away and trade items with other WSU students. Sign in with
a verified WSU email to save searches, publish a listing, make an offer,
message another student or arrange a campus meetup.

[Compare all five pages](docs/screenshots/README.md) ·
[Before](docs/screenshots/before/) · [After](docs/screenshots/after/) ·
[Mobile Lighthouse results](docs/screenshots/README.md#lighthouse)

<p>
  <a href="docs/screenshots/after/listing-detail-1280-light.jpg"><img src="docs/screenshots/after/listing-detail-1280-light.jpg" width="60%" alt="Desktop listing with a monitor photo, price, actions and campus meetup details"></a>
  <a href="docs/screenshots/after/login-390-dark.jpg"><img src="docs/screenshots/after/login-390-dark.jpg" width="25%" alt="Mobile WSU email sign-in in dark mode"></a>
</p>

## Design principles

- **Type** follows the device's system fonts, with self-hosted Inter Variable
  as the fallback. Headlines scale from 40 to 80 px and section titles from
  32 to 56 px, with weight 600, 1.05 line height and −0.025 em tracking.
  Body text uses 17 px at 1.47 line height.
- **Space** starts with a 4 px unit. Consistent 4∶5 card images make listings
  easy to scan. Forms use one column and controls at least 48 px tall.
- **Color** uses WSU crimson (`#A60F2D`) as the accent against alternating
  neutral bands. Light and dark modes share the same hierarchy.
- **Materials** use translucent surfaces for navigation and overlays.
  Solid surfaces take over when blur is unavailable or the browser requests
  reduced transparency.
- **Motion** uses opacity and transforms over 0.2–0.6 seconds with
  `cubic-bezier(.32, .72, 0, 1)`. Reduced motion removes section transitions.
  Students control the featured images and scrolling.
- **Accessibility** includes keyboard navigation, visible focus rings, and
  inline form errors. Mobile bars account for device safe areas. Browser
  checks cover narrow layouts, native zoom, and display preferences.

Edit [tokens.css](frontend/src/styles/tokens.css) for shared values.
[main.jsx](frontend/src/main.jsx) loads tokens, base rules, components and
page styles in that order.

## Run locally

Use Node.js 24, Python 3.12–3.14 and [uv](https://docs.astral.sh/uv/).
Open two terminals in the repository root.

### API

Use an empty local development database. The optional seed command adds
fictional accounts and listings the first time you run it.

```sh
cd backend
uv sync --locked --all-extras --no-install-project
uv run --no-sync python -m app.seed
uv run --no-sync python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The API defaults to SQLite. [API docs](http://localhost:8000/docs) include
the upload and sign-in routes. Keep development mode on your own computer.
It displays the current six-digit code on the sign-in screen. Use only test
accounts, such as the seeded `avery.chen@wsu.edu`. If you request another
code, use the newest one.

### Website

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173) and keep the default API address
`http://localhost:8000` for local sign-in. Mixing `localhost` and `127.0.0.1`
in browser URLs can prevent the browser from sending the refresh cookie.

In VS Code, open the directory containing both apps and select the Python
interpreter in `backend/.venv`. After installing dependencies, press **F5**
and choose **ZZU API: FastAPI (local)**. Run **Terminal → Run Task → ZZU:
frontend dev server** for the UI.

## Checks

[Marketplace CI](.github/workflows/ci.yml) runs on pull requests and pushes
to `main`. Run the following after installing dependencies. Use disposable
test data. The Playwright suite starts Vite on port 4173 and uses API fixtures.
The zoom test uses Playwright's bundled Chromium and a temporary test extension
to set native browser zoom.

```sh
cd backend
uv run --no-sync python -m ruff check app tests preview.py
uv run --no-sync python -m pytest
uv export --locked --all-extras --no-emit-project --format requirements.txt --quiet -o .venv/zzu-audit.txt
uv tool run --from pip-audit==2.10.1 pip-audit --require-hashes --disable-pip --strict -r .venv/zzu-audit.txt

cd ../frontend
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm audit
```

On Linux, use `npx playwright install --with-deps chromium` if the system
libraries are missing. For an existing Chromium installation, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable. On Windows,
`scripts/check-local.ps1 -E2E` also runs the project checks with installed
dependencies. Run the dependency audits separately.

## Private preview

The owner-only Cloud demo uses eight sample listings and a separate SQLite
database under `backend/.preview/`. Choose **Try a demo account**, select
Avery or Jordan, then choose **Get demo code** and **Sign in**. Open the inbox
to read their sample conversation. No email leaves the demo. Use fictional
data only. The preview is temporary.

The launcher requires an authenticated Cloud preview host and a separate
build. The production image excludes this launcher and the demo database.

```sh
cd frontend
VITE_API_BASE=/api VITE_DEMO=true npm run build -- --outDir dist-demo
```

## Deploying the upgrade

Follow the [hosting guide](docs/hosting.md) and [security checklist](SECURITY.md).
Deploy the API and frontend together. The root Dockerfile builds the UI with
`VITE_API_BASE=/api` and `VITE_DEMO=false`. The server runs Alembic before
starting one worker. Keep `ZZU_DEBUG=false` and configure exact HTTPS origins.
For a split deployment use a same-site API origin, configure the frontend's
`VITE_API_BASE` at build time and run `alembic upgrade head` in the backend
environment before startup.

This upgrade adds no required environment variables or database migration.
The current Alembic revision is `20261216_0007`. New uploads include WebP
sizes up to 400, 800 and 1600 px where the source permits. Older listings
use their original URLs. Run `python -m app.cleanup` daily to archive expired
listings, remove stale uploads and prune old rate limits.

The v3 service worker clears the v1 and v2 caches on activation. Reload open
tabs after deployment. If the old UI persists, unregister the site's worker
under **DevTools → Application → Service workers**, remove this site's
`zzu-thrift-*` entries under **Cache storage** and reload.

## Project history

The combined repository preserves both original histories. Read the first
project story with `git show 291d8b7:README.md` and the pre-merge FastAPI
release with `git show 8bb0629:README.md`. Keep any older MongoDB data
backed up separately. The code merge did not import accounts, messages,
images or listings. Users verify their WSU email in the SQL version.

Search still weights title and description 60/40 and expands campus synonyms
locally. Old search, create and profile links open their current equivalents.
Legacy conversation and MongoDB edit links lead to the inbox and seller
dashboard. Verify rights to photos and university marks before public release.
