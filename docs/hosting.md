# Hosting ZZU Thrift

The live site uses four services. [render.yaml](../render.yaml) describes everything on Render.

| Service | What it does | Cost, checked December 28, 2026 |
|---|---|---|
| Render web server | Runs the website and API | $7 a month |
| Render PostgreSQL | Stores accounts, listings and messages | $6 a month, plus $0.30 per GB |
| Render daily job | Copies the database and photos | $1 a month minimum |
| Cloudflare domain | The site's address, needed for email and photos | About $10 a year for a .com |
| Cloudflare R2 | Stores photos and backups | Free up to 10 GB |
| Resend | Sends sign-in codes | Free up to 100 emails a day |

That is about $15 a month plus the domain. Student funds pay for it, so stay on these plans. Check [Render's prices](https://render.com/pricing) before
buying, and get the owner's approval for each purchase.

The private demo needs none of this. Never put its database, keys, sample accounts or debug mode on a
public server.

Before inviting students, also work through [launch readiness](launch-readiness.md) and
[legal operations](legal-operations.md).

## 1. Buy the domain

Buy it in Cloudflare under **Domain Registration**. The next two steps need it. The steps below use
`example.com`, so replace it with the real name.

## 2. Create the photo and backup storage

In Cloudflare, open **R2** and create two buckets.

**Photos**, for example `zzu-photos`:

1. In its settings, connect the custom domain `images.example.com`. Do not use the `r2.dev` address,
   because Cloudflare limits its traffic and means it for testing.

**Backups**, for example `zzu-backups`. Keep this one private, with no domain and no `r2.dev` address:

1. Add a **bucket lock rule** for the whole bucket that keeps files for 30 days. Nobody can delete or
   change a copy during that time, even with the backup job's keys.
2. Add an **object lifecycle rule** that deletes files starting with `database/` after 30 days.
3. Add another that deletes files starting with `photos/` after 60 days. Each month gets a full set of
   photos, so a shorter time would remove photos that are still in use.

Then create two R2 API tokens with **Object Read & Write**, each limited to one bucket. Never give the
site an admin token.

## 3. Set up email

1. In [Resend](https://resend.com/domains), add the domain and create the DNS records it asks for in
   Cloudflare. Wait until it says verified.
2. Create an API key with sending access only.

Codes cannot reach students from Resend's test sender, and the server refuses to start with it.
Activity emails start turned off (`EMAIL_NOTIFICATIONS`) so sign-in codes get the daily allowance.
`OPERATOR_EMAIL` gets an alert for each new sign-up and admin sign-in, at most 10 of each a day, and a summary
every morning. New reports go out together, in at most one email an hour. Leave it empty to turn them off. Never send copies of sign-in codes to it.

The free plan sends 100 emails a day, and the count restarts at midnight UTC. After that, nobody can get
a code until the next day. The sign-up form can use 60 of them a day (`NEW_ACCOUNT_CODES_PER_DAY`), at most 40
from one network (`NEW_ACCOUNT_CODES_PER_NETWORK`), so made-up sign-ups can't stop members from signing in.
Invite students in groups of about 40 a day, which leaves room for resent codes. A sign-in lasts 30 days from the
last visit, and 180 days at most. If the log says the Resend allowance is used up, pause
invitations.

## 4. Create the services on Render

1. Select **New**, then **Blueprint**, and connect the ZZUthrift repository. Render lists one web
   service, one database and one cron job with their prices. **Applying it starts the charges.**
2. Render asks for these values. Type them only into Render, never into the code or a chat.

   | Name | Value |
   |---|---|
   | `RESEND_FROM` | `ZZU Thrift <codes@example.com>` |
   | `RESEND_API_KEY` | The Resend key |
   | `S3_BUCKET` | The photo bucket's name |
   | `S3_ENDPOINT_URL` | `https://ACCOUNT_ID.r2.cloudflarestorage.com` |
   | `S3_PUBLIC_BASE_URL` | `https://images.example.com` |
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | The photo token's keys |
   | `BACKUP_S3_BUCKET` | The backup bucket's name |
   | `BACKUP_ACCESS_KEY_ID`, `BACKUP_SECRET_ACCESS_KEY` | The backup token's keys |

   To keep backups in a different account, also set `BACKUP_S3_ENDPOINT_URL` on the backup job.
3. Render creates the sign-in secret and connects the database by itself. The database accepts no
   connections from the internet. The server updates the database tables each time it starts.
4. Add the domain in the web service's settings and create the DNS record Render shows. Then set
   `CORS_ORIGINS` to the exact address, such as `https://example.com`. Separate several addresses with
   commas and no spaces. Without it, only the `onrender.com` address can sign in. Emails take their links
   and photo from the first address.

Keep the web service at one instance, because live messages do not cross between instances. New
versions go live only when you press **Manual Deploy**.

## 5. Check it before inviting anyone

1. Open the site and visit `/login` directly. There must be no demo banner and no code on the screen.
2. Sign in with a real WSU mailbox. Upload a photo, restart the service and check the photo is still there.
3. With two people who agreed to help, test saved items, messages, blocking and reporting. Read
   [SECURITY.md](../SECURITY.md) too.
4. Check that visitors have separate rate limits. From two networks, such as campus Wi-Fi and a phone,
   request codes for addresses you control. First set `CODES_PER_NETWORK` to `3` on the web service, so
   the check doesn't use up the day's emails. After 3 requests in 10 minutes the first network must be
   refused and the second must still work. Then repeat from the refused network with a made-up
   `CF-Connecting-IP` header. It must stay refused. If either check fails, ask Render which header it
   always overwrites and update `CLIENT_IP_HEADER`.
   Remove `CODES_PER_NETWORK` afterward. The normal limit is 150, because a class can share one address.
5. Give your account admin access by running `python -m app.admin YOUR_WSU_EMAIL` in the web service's
   shell. Sign in again and open **Operations** from the account menu. It must say LIVE PRODUCTION.
6. Open the backup job and select **Trigger Run**. Check that both kinds of files appear in the backup
   bucket and that the backup warning in Operations goes away.
7. Turn on Render's failure notifications. In Sentry, point the free plan's uptime monitor at
   `/api/ready`. Copy the project's DSN into `SENTRY_DSN` on the web service. To send a test alert, run
   this in its shell and check that the email arrives:
   `python -c "from app import errors; errors.start(); raise RuntimeError('Test alert')"`.
   Sentry gets the kind of error, the lines of code and the route pattern. The full message stays in
   Render's logs. Search them for the report's `reference`. `backend/app/errors.py` decides what is sent.
8. Do the practice restore below.

If a check fails, pause invitations and read the logs. Only go back to an app version that works with
the current database. Leave the database and buckets alone.

## Backups and recovery

There are two kinds of database backup:

- **Render's own.** It can rebuild the database as it was at any moment in the last 3 days, as a new
  database. Use this first. It disappears if the database is deleted.
- **The daily copy.** `python -m app.backup` runs at 10:00 UTC and copies the database and photos to the
  backup bucket. Use it if Render's own backup is gone, or for photos. You can lose up to 24 hours.

Operations warns admins when no daily copy has succeeded in 36 hours. Database copies last about 30
days and photo copies about 60, so data from deleted accounts can remain in them that long.

Before each release that changes the database, run the backup job by hand. Migrations here only add to
the database, so the previous app version keeps working. Roll back the app, not the database.

### Practice restore

Do this before launch and every three months. Never restore over the live database. It needs
[PostgreSQL 17](https://www.postgresql.org/download/) on your computer, with its `bin` folder on the path.

1. Download the newest file under `database/` from the backup bucket. In its folder, run:

   ```sh
   createdb --host=localhost --username=postgres zzu_restore
   pg_restore --host=localhost --username=postgres --dbname=zzu_restore --exit-on-error NEWEST.dump
   psql --host=localhost --username=postgres --dbname=zzu_restore --command="select count(*) from users"
   ```

2. Compare the number of users with the live site. Open a few photos from the newest folders under `photos/`.
3. Write down the date, how long it took and anything missing.
4. The copy holds real students' data. Remove it with
   `dropdb --host=localhost --username=postgres zzu_restore` and delete the download.

In a real recovery, restore into a new empty Render database and point `DATABASE_URL` at it. Then delete
again any account deleted after the copy was made. If the old database still opens, look for
`self_delete` and `anonymize` in its `moderation_actions` table.
