# Launch readiness

Reviewed December 22, 2026 against four BreakingBreach guides: App Launch Checklist, Pre-Launch AI
Security Checklist, Protect Your App From Data Loss, and Build Apps That Don't Break.
This is an engineering review. It is not legal advice or a statement of compliance.

**Done** means the code does it and a test or a local run checked it. **Setup** means it depends on
a hosting account that does not exist yet. **Owner** means only the operator can decide or do it.

## Before inviting students

| Blocker | Who |
|---|---|
| Before going public, keep a copy of WSU's written permission for the cougar logo and campus photos, and check that it covers a public site. The owner confirmed permission for the current demo on December 22, 2026. This review has not seen it. | Owner |
| Before ZZU Thrift earns money or becomes a business, get written permission from GIS@wsu.edu for the campus map. WSU's terms allow personal, non-commercial and educational use with credit, and prohibit commercial use without permission. | Owner |
| Choose the legal operator and a public postal address. Add them to the terms and contact section. | Owner |
| Register a DMCA agent and publish the same details. See [legal operations](legal-operations.md). | Owner |
| Have a Washington attorney review the terms, privacy policy, retention periods and age limit. | Lawyer |
| Switch on the daily backup job, which is built and tested locally, and complete one practice restore. See [hosting](hosting.md#backups-and-recovery). | Setup |
| Confirm that real sign-in email arrives and that visitors have separate rate limits. | Setup |
| Add `SENTRY_DSN` on Render and send one test alert. The uptime monitor is running. Name a backup person. | Setup |

## App Launch Checklist

| Topics | Status |
|---|---|
| 1 Privacy policy | Done from the actual data model. Owner: name the operator, and name the providers once chosen. |
| 2–4 Terms, acceptance, records | Done. Boxes start unticked, `consent_records` keeps every acceptance, and `docs/policies` keeps the text. |
| 5, 23–26 Refunds, timers, fees, renewal, cancellation | Not applicable. The app takes no payments and has no subscriptions or countdown offers. |
| 6 Business contact | Email is published. Owner: legal name and address. |
| 7–8 Cookie banner, trackers | Not needed now. There is one sign-in cookie. The campus map from Esri has its own usage tracking, so it loads only after a click, and the privacy policy says so. Review this before adding any. |
| 9–10 Marketing consent, unsubscribe | Not applicable. The app sends sign-in, deletion and optional activity email only. Add an unsubscribe link before sending marketing. |
| 11–12 Less data, retention | Done. Daily cleanup enforces the published periods. Messages and resolved reports are deleted after 1 year. |
| 13 Access and deletion | Done. Students download their data and delete their account from their profile. |
| 14 Children | The app is for adults and age is self-declared. Lawyer: confirm this is enough. |
| 15, 32 AI training, AI labels | No AI features. The policy says content is not used for AI training. |
| 16 SDK audit | Done. The website ships React, React Router and the Inter font, and no analytics SDK. |
| 17–18 Provider agreements, subprocessors | Setup: accept each provider's data agreement and list the providers. |
| 19–21 Contrast, alt text, keyboard | Automated tests cover key pages. Listing photos use the title and photo number as alt text. Not done: a full screen-reader review. |
| 22 Dark patterns | Done. Deleting an account takes one screen on the profile. |
| 27–31 Claims, reviews, SOC 2, uptime, logos | Removed invented "typical campus prices" and "Your data is safe". Only confirmed buyers can review. No certification or uptime claims. Owner: public-launch permission for the WSU logo. |
| 33–34 Licenses | Done for shipped code and the font, at `/licenses.txt`. A test rejects unreviewed licenses. Owner: photo rights. |
| 35 Copyright notices | The policy and process exist. Owner: register the agent. |

## AI Security Checklist

The app has no AI model, prompt, agent or AI provider, so the model-specific controls do not apply. Review
all 25 before adding an AI feature. The general controls are in place: secrets stay on the server, photos
are size-limited and re-encoded, identity comes from the session, a content security policy is set, and
requests have limits and timeouts. Setup: give the app a database login that cannot create or drop databases.

## Protect Your App From Data Loss

| Controls | Status |
|---|---|
| Separate test and live systems | Tests use temporary databases, demo data refuses to load in production, and Operations shows a LIVE PRODUCTION label. Setup: separate accounts. |
| Bulk deletes and limits | There are no bulk-delete screens. Cleanup has a preview and removes at most 500 files per run. |
| Confirmation and authorization | Done on the server. Account deletion needs a fresh emailed code and typed confirmation. The operator command previews first. |
| Trash and restore | Done. Owners can restore a listing for 7 days. Listings a moderator removed cannot be restored by the owner. |
| Deletion log | Done for accounts and moderation in `moderation_actions`. Setup: a database login that cannot edit the log. |
| Migrations and rollback | Migrations only add. Tested on SQLite. CI now also runs them on PostgreSQL. |
| Backups, point-in-time recovery, alerts, restore drill | The daily backup job and its missed-backup warning are done, and a restore worked locally on December 28, 2026. Setup: the hosting accounts, Render's 3-day recovery and a restore of a real copy. |

## Build Apps That Don't Break

| Topics | Status |
|---|---|
| Data integrity | Done. Offers change with compare-and-update, and selling an item ends its other offers. |
| Timeouts and failures | Done for the database, storage, email and browser requests. One failed photo no longer stops cleanup. |
| Safe retries | Done. Retried messages and offers are stored once. Reconnections are spread out. |
| Sign-in | Done. Sessions end 30 days after the last visit, or after 12 hours if someone chooses not to stay signed in, and students can sign out everywhere. Owner: operators sign in with email codes only, so protect their WSU mailboxes with multi-factor sign-in. |
| Access control | Done, with two-account tests. Buyers' identities are now visible only to the buyer and seller. |
| Input and uploads | Done. Request size, paging and list lengths are limited. |
| Logs and alerts | Request IDs, private structured logs and cleanup and backup warnings are in place. Sentry watches `/api/ready` and receives errors without personal details. Setup: `SENTRY_DSN` and one test alert. |
| Load | Main searches are paged and rate-limited. Not done: a load test. The inbox loads every conversation at once, and the app must run as one instance. |
