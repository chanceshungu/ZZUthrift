# Hosting ZZU Thrift on one Render instance

The owner-only demo needs no third-party services. The steps below are for a
separate hosted environment. A Render web service has a public URL. Keep the
owner demo private and never deploy its database, keys, sample logins or debug
mode to a public host.

## Before provisioning

Use a free workspace, a new free database project and an email provider with
a verified sending domain. Check the plan and usage limits before creating
resources. Skip anything that requires a purchase or enables paid overages
unless the owner approves. A domain may cost money. If none is available,
keep using the private preview. Free services can sleep and have limited
backup and recovery options.

Review the [legal and safety operations guide](legal-operations.md), verify the monitored support mailbox, complete the designated-agent filing, and review the public policies before inviting students.

## Set secrets in the service dashboard

1. Create a dedicated [Supabase](https://supabase.com/dashboard) PostgreSQL
   project. Disable the Supabase Data API for this project before creating
   tables. The FastAPI server owns authorization. The SQL tables must not be
   available directly through automatically generated public endpoints.
   Use a direct or session connection compatible with psycopg and UTC
   session settings. Set `DATABASE_URL` to a URI beginning with
   `postgresql+psycopg://`, URL-encode the password and use TLS. Avoid
   transaction pooling. Back up an existing database before any migration.
2. Configure an S3-compatible image bucket. Supabase Storage with its S3
   endpoint is an option within the same project. Use a dedicated bucket
   for public product images, private write access and a read-only delivery
   URL. Set `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT_URL`, `S3_PUBLIC_BASE_URL`,
   `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. The endpoint is for
   uploads. The public base URL must serve objects under `/listings/<key>`.
   Check access for avatar pictures before allowing personal photos.
3. Verify a sending domain with [Resend](https://resend.com/domains). Use
   a sending-only key for `RESEND_API_KEY` and a sender on that domain for
   `RESEND_FROM`. The test sender cannot send codes to arbitrary students.
   The free Render plan limits SMTP, so the blueprint uses HTTPS. Optional
   notification mail starts disabled to reserve email capacity for sign-in.
   Check provider logs for delivery failures. Login responses intentionally
   do not disclose which accounts exist.

## Deploy and verify

1. In Render, select **New → Blueprint**, connect the private ZZUthrift
   repository and review `render.yaml`. It requests one free web service,
   with manual updates and no additional Render resources. Review the cost
   before applying. Keep the production defaults for debug and schema creation.
   Render generates the JWT secret. Never enter secrets in Vite settings.
2. The container runs Alembic before startup. It uses `RENDER_EXTERNAL_URL`
   for the allowed origin unless `CORS_ORIGINS` is set. For custom hosts,
   supply the exact HTTPS origins separated by commas without spaces.
   Run one instance for WebSocket delivery.
3. Check `/api/`, `/api/listings` and a direct visit to `/login`. Confirm
   there is no demo banner and no debug code in sign-in responses. Test a
   real inbox with permission, refresh a session, upload an image and
   verify it survives a restart. Test saved items, messages, blocking and
   reporting with two consenting accounts. Review [SECURITY.md](../SECURITY.md)
   before inviting students.
4. Check that visitors have separate rate limits. From two networks, such as
   campus Wi-Fi and a phone, request codes for addresses you control. After 10
   requests in 10 minutes the first network must be refused and the second must
   still work. Then repeat from the refused network with a made-up
   `CF-Connecting-IP` header. It must stay refused. If either check fails, ask
   Render which header it always overwrites and update `CLIENT_IP_HEADER`.
5. Register on the live site, then give that account admin access by running
   `python -m app.admin YOUR_WSU_EMAIL` in the server's shell. Reload the site and open
   **Operations** from the account menu. It must say LIVE PRODUCTION and, after
   the first run, show no cleanup warning.
6. Point an uptime monitor at `/api/ready` and send its alerts to
   `chance.shungu@wsu.edu`. Trigger one test alert.
7. If a check fails, pause invitations and review the logs. Revert the
   application only to a version compatible with the current database. Keep
   the database and bucket intact.

## Backups and recovery

Supabase's free plan [does not back up the database](https://supabase.com/docs/guides/platform/backups),
and database backups never include uploaded photos. Until you set up backups, one
mistake or a lost project loses everything.

Decide these first and write them down:

- **How much recent data can you lose?** With daily copies, up to 24 hours.
- **How long can the site be down?** Time a practice restore to find out.
- **How long do you keep copies?** 30 days is a reasonable start. It also limits how
  long deleted accounts survive in backups.

Then:

1. Copy the database daily with `pg_dump --format=custom`, using a separate
   read-only login. Copy the image bucket on the same day so photos and
   listings match.
2. Encrypt the copies and store them in another account. The app's credentials
   must not be able to change or delete them.
3. Get an alert when a daily copy is missing.
4. Before each release with a migration, take a fresh copy. Migrations here only
   add to the database, so the previous app version keeps working on the new
   schema. Roll back the app, not the database.

Practice before launch, and every three months:

1. Restore the newest copy into a **new, empty** project. Never restore over the live one.
2. Start the app against it with test email and storage settings.
3. Sign in, open a listing with photos, and open a conversation.
4. Delete again any account deleted after the copy was made. Look for `self_delete`
   and `anonymize` in the live `moderation_actions` table.
5. Record the date, the time it took and anything missing. Then delete the restored project.
