# Security notes

## Reporting

Do not open a public issue for a vulnerability involving student data. Contact the
operating team privately through the campus organization contact and include steps
to reproduce, affected routes, and expected impact.

## Production requirements

- Set `ENVIRONMENT=production`, `DEBUG=false`, a unique 32+ character `JWT_SECRET`,
  exact `CORS_ORIGINS`, SMTP settings, Postgres, and durable S3-compatible storage.
- Run `alembic upgrade head` before each API deployment.
- Use HTTPS for both web and API origins. Prefer same-site custom subdomains for the
  HttpOnly refresh cookie; if that is impossible, set `REFRESH_COOKIE_SAMESITE=none`.
- Run `python -m app.cleanup` daily and review the in-app Operations queue.

## Dependency-audit exception

As of August 5, 2026, `npm audit` reports GHSA-qwww-vcr4-c8h2 against React Router
7.18.2. The advisory applies to React Server Components action handling. ZZU Thrift
is a static Vite single-page application using `BrowserRouter`; it has no RSC,
server actions, framework/data-router actions, or React Router server runtime.

The affected execution path is therefore not present here. React Router 7.11.0 is
not an acceptable downgrade because the current audit database reports multiple
older redirect, SSR, and deserialization advisories against that range. Re-run
`npm audit` regularly and upgrade as soon as a release fixes the RSC advisory.
