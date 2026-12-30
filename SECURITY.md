# Security and launch checklist

## Report a vulnerability

Do not create a public issue that exposes student data, account tokens, or system secrets.
Contact the operating team privately with reproducible steps and the affected routes.

Use `zzuthrift@gmail.com` for private vulnerability reports and follow the [legal and safety operations guide](docs/legal-operations.md#security-incident-and-breach-response) for triage, escalation and breach notification.

## Sessions and real-time messages

The following paths are relative to the API. The combined server prefixes
them with `/api`. Deploy the new API and web build together.

1. After email verification, the browser holds the 15-minute access JWT in
   memory in `frontend/src/api.js`. Startup removes the old `zzu_token` key
   from local storage. A reload restores the session with `POST /auth/refresh`
   using the rotating `zzu_refresh` cookie. This cookie is HttpOnly, Secure
   in production, scoped to `/auth` or `/api/auth`, and SameSite=Lax by
   default. Keep the frontend and API on the same site. An expired or missing
   refresh cookie requires a new sign-in.
2. Refresh, logout, ticket requests and the WebSocket handshake validate the
   browser's Origin with `enforce_trusted_origin`. Use exact HTTPS origins in
   `CORS_ORIGINS`. The proxy must preserve the browser's Origin header.
3. Each connection starts with an authenticated `POST /auth/ws-ticket`.
   The bearer JWT stays in the HTTP Authorization header. The browser opens
   `/ws?ticket=<opaque-value>` over WSS. The server stores only a SHA-256
   digest of each random 256-bit ticket and consumes it once within 30 seconds.
   At most 4,096 unconsumed tickets are retained. Session validity is checked
   again at connection time. Access expiry closes the socket, and logout
   revokes the session and closes its sockets.
4. Run **one worker on one instance**. Both the ticket store and live socket
   registry are in memory. Scaling out requires atomic ticket consumption in
   shared storage, shared session revocation and cross-worker event delivery.

Redact query strings on WebSocket requests in proxy, CDN and monitoring logs.
The application clears the query before Uvicorn logs the handshake. Upstream
services may log it earlier. Exclude Authorization, cookies, one-time codes
and auth response bodies from logging. Never cache API responses. The v3
service worker caches public app files only. Memory storage limits credential
persistence. An injected script could still act as a signed-in user, so
preserve `script-src 'self'` and review changes to rendered user content.

## Production configuration

The Docker images for the API default to production. The included
`docker-compose.yml` is for local development. Keep secrets in your hosting
provider's secret manager. Only public build settings belong in Vite.

- Use `ENVIRONMENT=production`, `ZZU_DEBUG=false`, `AUTO_CREATE_SCHEMA=false`
  and `ALLOWED_EMAIL_DOMAIN=wsu.edu`. Never enable demo sign-in on a public host.
- Generate a unique, high-entropy `JWT_SECRET` with at least 32 characters.
- Use a private PostgreSQL `DATABASE_URL` with TLS. Back up the database
  before migrations. The combined container runs `alembic upgrade head` on
  startup. Run it separately before launching a standalone API. The existing
  head is `20261230_0011`, which records when a sign-in last confirmed an emailed code.
- On startup the combined server creates a second PostgreSQL login, `zzu_app`, and serves the site with it.
  It cannot change tables, and it can only add to `moderation_actions` and `consent_records`. It can still
  edit and delete other rows, so backups matter. If the host refuses, the log says "Could not set up the
  limited database login" and the site uses the owner's login.
- Use `STORAGE_BACKEND=s3`, `S3_BUCKET`, an HTTPS `S3_PUBLIC_BASE_URL` and
  scoped credentials. Verify read access to listing variants and deletion of
  every size. Keep writes private.
- Configure `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and `RESEND_FROM` on
  a verified domain or use `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_FROM`
  and provider credentials. Set delivery quotas. `EMAIL_NOTIFICATIONS=false`
  reserves email for sign-in.
- Set `CORS_ORIGINS` to a comma-separated list of exact HTTPS origins without
  spaces or wildcards. The combined Render entry point can use
  `RENDER_EXTERNAL_URL` for the default origin.
- Use `VITE_API_BASE=/api` and `VITE_DEMO=false` in the combined build.
  For separate hosting, point `VITE_API_BASE` to the HTTPS API at build time.
  Vercel uses the `frontend` root, `npm run build` and the `dist` output.
  Docker/nginx accepts the same URL as a build argument.

## Rate limits and cleanup

SQL-backed atomic rate limits use HMAC digests of email addresses and IPs.
Browsing listings, wanted posts and profiles is limited in memory (`browsing.py`), to 180 requests
a minute for a member and 300 for a signed-out network. This slows copying down. It cannot stop it.
Behind a proxy, set `CLIENT_IP_HEADER` to a header that the proxy always
overwrites. Without it, all visitors share one IP quota and sign-in stops for
everyone after 10 code requests in 10 minutes. Verify that separate
clients have separate quotas. Configure provider quotas and admin MFA.

With `AUTO_CLEANUP=true` the app runs cleanup once a day while it is awake. Or
schedule `python -m app.cleanup` yourself. Preview the counts with `--dry-run`.
Cleanup applies the periods in the privacy policy: it archives expired listings,
erases photos of listings deleted more than 7 days ago, removes unattached
uploads after one day, messages and resolved reports after one year, usage events after 90 days, unconfirmed sign-ups after
7 days, expired sessions, and rate limits unused for 14 days. Operations shows a
warning when cleanup has not succeeded for 36 hours.

## Logs and errors

Each API response carries an `X-Request-ID`. The app logs that ID with the method,
route pattern, status and duration. It never logs real paths, queries, bodies,
addresses or codes. A failed request shows its ID to the student as a reference.
Search the host's logs for it.

## Admin sign-ins

Admin sign-ins end 12 hours after the last visit and after 7 days at most. Each one emails
`OPERATOR_EMAIL`. Removing content, suspending and restoring need a code entered in the last 15 minutes.
Students hear about a sign-in from a browser that has not used their account before, in the bell and by
email (15 emails a day for everyone). The `zzu_device` cookie marks known browsers and signs nobody in.
In production the API guide is off and responses carry `Strict-Transport-Security`.

## Operator-only verification for all 20 original audit items

| # | Check | Verify in code or provider |
|---|---|---|
| 1 | Next.js middleware auth | The frontend uses React and Vite. FastAPI enforces protected endpoints. |
| 2 | Exposed Git metadata | Deploy only built `frontend/dist`. In hosting or nginx, block `/.git/` and `/.env`. Verify neither path returns secrets on frontend or API origins. |
| 3 | Open storage/database rules | In object-storage provider set bucket **Block Public Access** or equivalent, least-privilege read/write/delete credentials, and private object origin behind a public-read CDN for listing images. No Firebase/Supabase rules are in use in this version. |
| 4 | Client-controlled payment price | Marketplace owners choose listing prices and users make offers. No integrated checkout exists. If payments are added, the backend must determine charge amounts from server-validated transaction records, not client-provided prices. |
| 5 | Login throttling | SQL-backed IP/email/OTP attempt limits are in place. Inspect trusted client-IP forwarding and admin MFA. |
| 6 | Publicly reachable database | Disable public PostgreSQL networking. Restrict inbound TCP/5432 and use TLS. Ensure backups are enabled and **perform a restore test**. |
| 7 | Third-party scripts | Serve scripts and Inter locally. Check that the deployed CSP includes `script-src 'self'` and `font-src 'self'`. |
| 8 | Unlimited send endpoints | Login requests and notification-email sends are rate limited. The app uses email only. Set outbound email quotas and country/recipient policies in the email provider. |
| 9 | AI with excessive access | Not applicable to current app. Keep any future model tools least-privilege, with secrets outside prompts and approval before irreversible actions. |
| 10 | Weak JWT secret | Production refuses default/short secrets and missing deployment settings. Confirm `JWT_SECRET` exists in backend environment. Keep its value private. |
| 11 | Race conditions | OTP consumption and offer-state transitions use conditional DB updates. Run concurrency tests against production-like PostgreSQL before deployment. |
| 12 | Unverified signup | Email-code challenge is required before an authenticated session. Public verified badges now depend on a recorded successful verification. |
| 13 | Dangling DNS | Inspect all `A`, `AAAA`, `CNAME`, wildcard and delegated `NS` records for unused or removed hosting targets. Remove stale records manually. |
| 14 | Server-side user URL fetches | None found in current API. For future remote importers block private/internal IPs and metadata endpoints. On EC2 set instance metadata **HttpTokens=required** (IMDSv2). |
| 15 | User input -> filesystem | Uploaded filenames are replaced with random storage keys. Arbitrary profile-avatar URL claims/deletes were disabled. |
| 16 | Host-header password reset | No password reset URLs in passwordless code flow. For any future magic links use a configured public app origin. |
| 17 | Public source maps | Vite build disables source maps. nginx blocks `.map`. Verify `dist` and public URLs contain no source-map content or sensitive source files. |
| 18 | Framing | Verify `frame-ancestors 'none'` on deployed HTML and API responses, including responses behind the proxy. |
| 19 | Open redirects | No matching user-controlled redirect in reviewed API. Validate future redirect targets against local paths/allowlist. |
| 20 | Account existence leaks | Production code requests return the same generic status/message for existing and unknown accounts, and successful email delivery runs in a background task. Development-only `debug_code` is never allowed in production. |

## Release checks

Run the [local checks](docs/development.md#checks) including both dependency audits.
CI audits the npm dependency tree and a hash-checked export of `uv.lock`
including development, PostgreSQL and S3 dependencies. Review advisories
again at release time.

In staging, verify HTTPS, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, CSP and API
`Cache-Control: no-store`. Test sign-in, reload, sign-out and reconnect.
Check that no JWT appears in browser storage or socket URLs. Use two
consenting accounts to test uploads, offers, messages, reporting and blocking.
Check backups, email delivery and cleanup before inviting students.
