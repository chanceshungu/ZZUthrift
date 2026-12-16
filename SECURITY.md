# Security and launch checklist

## Report a vulnerability

Do not create a public issue that exposes student data, account tokens, or system secrets.
Contact the operating team privately with reproducible steps and the affected routes.

## Required production configuration (code-enforced)

The backend Docker image defaults to `ENVIRONMENT=production`. The included
`docker-compose.yml` is **development-only** and binds both apps to loopback.

Before starting a production API set these **in the provider dashboard**, never in Git:

- `ENVIRONMENT=production`, `ZZU_DEBUG=false`, `AUTO_CREATE_SCHEMA=false`
- `JWT_SECRET`: unique high-entropy random value with at least 32 characters; do not paste
  it into tickets or chat. Authentication verifies JWT signatures on each protected request.
- `DATABASE_URL`: PostgreSQL connection with database credentials and TLS as required by
  your provider. Run `cd backend && alembic upgrade head` as part of deployment **before**
  launching the API. This includes the `20261027_0006` security migration and
  `20261216_0007` catalog migration.
- `STORAGE_BACKEND=s3`, `S3_BUCKET`, `S3_PUBLIC_BASE_URL` using HTTPS, and your
  S3-compatible provider's access configuration. No bucket credentials belong in frontend code.
- For HTTPS email, use `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and
  `RESEND_FROM` on a verified domain. For SMTP, use `EMAIL_PROVIDER=smtp`,
  `SMTP_HOST`, `SMTP_FROM` and provider credentials. Set provider quotas.
  `EMAIL_NOTIFICATIONS=false` keeps email for sign-in only.
- `CORS_ORIGINS`: a comma-separated list of exact HTTPS frontend origins, no wildcard.
- `ALLOWED_EMAIL_DOMAIN=wsu.edu` (default; enforced in production).

For a Vercel frontend project, confirm **Root Directory** = `frontend`,
**Build Command** = `npm run build`, **Output Directory** = `dist`, and build-time
**Environment Variable** `VITE_API_BASE=https://<your-api-origin>` (use your
actual HTTPS API hostname). For Docker/nginx, pass the same URL via the
`VITE_API_BASE` build argument. Do **not** place API secrets in Vite variables.

Disable default public database access, use TLS for frontend/API, and set up reliable
backups. Changes to DNS, buckets, production secrets, backups, billing and provider
settings are **manual checks only**; no changes are made by the security pull request.

## Shared rate limiting (#5 and #8)

The previous process-local limiter was replaced with a SQL-backed atomic
fixed-window limiter. It works across multiple API workers sharing the same
PostgreSQL database and also in local SQLite. It stores only HMAC digests of
email/IP rate-limit keys, not raw keys; stale counters are removed by
`python -m app.cleanup` after 14 days.

Run `python -m app.cleanup` daily in your backend environment. Verify the
load balancer forwards correct client IP metadata **only through trusted proxies**,
otherwise all users could appear to share one IP and exhaust the same quota.
Implement privileged-user MFA at the identity provider if available.
The provider should enforce its own email quota and recipient controls.

## Operator-only verification for all 20 original audit items

| # | Check | Verify in code or provider |
|---|---|---|
| 1 | Next.js middleware auth | Not applicable: React/Vite frontend; FastAPI enforces protected endpoints. |
| 2 | Exposed Git metadata | Deploy only built `frontend/dist`. In hosting or nginx, block `/.git/` and `/.env`; verify neither path returns secrets on frontend or API origins. |
| 3 | Open storage/database rules | In object-storage provider set bucket **Block Public Access** or equivalent, least-privilege read/write/delete credentials, and private object origin behind a public-read CDN for listing images. No Firebase/Supabase rules are in use in this version. |
| 4 | Client-controlled payment price | Marketplace owners choose listing prices and users make offers. No integrated checkout exists. If payments are added, the backend must determine charge amounts from server-validated transaction records, not client-provided prices. |
| 5 | Login throttling | SQL-backed IP/email/OTP attempt limits added; inspect trusted client-IP forwarding and admin MFA. |
| 6 | Publicly reachable database | Disable public PostgreSQL networking; restrict inbound TCP/5432 and use TLS. Ensure backups are enabled and **perform a restore test**. |
| 7 | Third-party scripts | Frontend JS is served locally. Google Fonts CSS/font requests remain external; review any future CDN scripts for integrity and maintenance. |
| 8 | Unlimited send endpoints | Login requests and notification-email sends are rate limited; no SMS provider or phone numbers. Set outbound email quotas and country/recipient policies in the email provider. |
| 9 | AI with excessive access | Not applicable to current app. Keep any future model tools least-privilege, with secrets outside prompts and approval before irreversible actions. |
| 10 | Weak JWT secret | Production refuses default/short secrets and missing deployment settings. Confirm `JWT_SECRET` exists in backend environment; **do not share or rotate values as part of this review**. |
| 11 | Race conditions | OTP consumption and offer-state transitions use conditional DB updates. Run concurrency tests against production-like PostgreSQL before deployment. |
| 12 | Unverified signup | Email-code challenge is required before an authenticated session. Public verified badges now depend on a recorded successful verification. |
| 13 | Dangling DNS | DNS provider: inspect all `A`, `AAAA`, `CNAME`, wildcard and delegated `NS` records for unused or removed hosting targets. Remove stale records manually. |
| 14 | Server-side user URL fetches | None found in current API. For future remote importers block private/internal IPs and metadata endpoints. On EC2 set instance metadata **HttpTokens=required** (IMDSv2). |
| 15 | User input -> filesystem | Uploaded filenames are replaced with random storage keys. Arbitrary profile-avatar URL claims/deletes were disabled. |
| 16 | Host-header password reset | No password reset URLs in passwordless code flow. For any future magic links use a configured public app origin. |
| 17 | Public source maps | Vite build disables source maps; nginx blocks `.map`. Verify `dist` and public URLs contain no source-map content or sensitive source files. |
| 18 | Framing | CSP `frame-ancestors 'none'` is set in Vercel, nginx and Netlify configs; **check the actual HTML response header** in deployed hosting. |
| 19 | Open redirects | No matching user-controlled redirect in reviewed API; validate future redirect targets against local paths/allowlist. |
| 20 | Account existence leaks | Production code requests return the same generic status/message for existing and unknown accounts, and successful email delivery runs in a background task. Development-only `debug_code` is never allowed in production. |

## Required release checks — not run by this remote code-only audit

Run these commands on a trusted checkout with the project's existing dependencies.
The audit did not install anything and does not claim these tests passed:

```sh
cd backend
python -m pytest
python -m ruff check app tests
alembic upgrade head

cd ../frontend
npm test
npm run build
npm run test:e2e
```

Before publishing, check the production deployment logs for startup validation
errors, verify HTTPS and the CSP response header, and test a complete student
login, image upload, offer, and messaging flow against **staging**, not production.
Keep the PR unmerged until these checks pass and the operator-only steps are done.

## Dependency advisory follow-up

A prior audit (August 2026) mentioned a React Router 7.18.2 advisory for React
Server Components. ZZU Thrift uses a static Vite BrowserRouter frontend, not
React Server Components. Nevertheless the safety of any dependency exception
must be re-evaluated with a fresh dependency audit before release. No packages
were installed or upgraded by this review.
