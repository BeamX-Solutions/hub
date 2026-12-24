# Hub

BeamX Solutions' client portal and team workspace, at **hub.beamxsolutions.com**.

- **Clients** sign in to send requests, talk to us on each request, follow progress, and see a log of the work we've done for them.
- **The BeamX team** sees every client, turns requests into tasks, assigns and schedules work on a shared board, keeps a backlog, and logs work.

Stack: Next.js 15 (App Router, server actions), Postgres (Supabase in production), Resend for email, hosted on Vercel.

## What's in Phase 1

| Area | What it does |
| --- | --- |
| Sign-in | Email + password. People are invited by link (no passwords are shared). Forgot-password emails a one-time link. Pausing someone or changing their role signs them out everywhere. |
| Roles | **Admin** (everything, including team members), **Staff** (requests, tasks, clients), **Client admin** (their company's requests, work log, and colleagues), **Client member** (requests and work log). |
| Requests | Clients (or staff, on a client's behalf) open requests. Each has a conversation thread. Staff can add **internal notes** the client never sees. Statuses: New → Accepted → In progress → Awaiting client → Done / Declined. A client reply on "awaiting client" or a closed request hands it back to the team automatically. |
| Tasks | A board (Backlog, To do, In progress, Review, Done) with one or more assignees, due date, priority, client and request. Filter by person or client. Unassigned tasks can be taken with one click. Tasks can be internal (no client). |
| Work log | Finishing a client task adds it to the client's work log (unless unticked). Staff can also log one-off work ("Renewed SSL") as visible or team-only. |
| Clients | Contact details, internal notes, projects (URL, hosting, repo, notes), and portal users. Archiving a client blocks their sign-in. |
| Dashboard | New requests, your tasks, overdue tasks, and recent activity. |
| Email | New request and client reply → the team. Staff reply and status change → the client. Assignment → each person added to a task. Invites and resets. |

Every client-side page and action is scoped to the signed-in user's own client in the database query itself, so one client can never see another's data.

## Running it locally

```bash
npm install
cp .env.example .env.local        # then fill in SESSION_SECRET and ENCRYPTION_KEY (see the comments in the file)
npm run db:local                  # terminal 1: local Postgres (no install needed), port 5433
npm run db:setup                  # creates the tables
npm run create-admin -- you@beamxsolutions.com "Your Name"   # prints a link to set your password
npm run dev                       # terminal 2: http://localhost:3000
```

Local settings go in `.env.development.local` (git ignores it):

```
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres
DB_MAX_CONNECTIONS=1
SITE_URL=http://localhost:3000
RESEND_API_KEY=
SUPABASE_URL=
INBOUND_EMAIL_DOMAIN=
RESEND_WEBHOOK_SECRET=
```

`npm run dev` reads it ahead of `.env.local`, and so do the scripts (`db:setup`, `create-admin`, `reset-2fa`, `seed-wiki`). So even if `.env.local` holds the live values, local work uses the local database with emails, file storage and email replies off. The scripts print which database they use; add `--live` to skip the local file and use `.env.local` (`npm run db:setup -- --live`). The local database lives in `.local-db/` and can be deleted at any time to start fresh. With emails off, their links are printed in the dev server log instead. The local database mixes up connections open at the same time, so stop `npm run dev` before running a script against it.

## Deploying (Vercel + Supabase)

1. Create a new Supabase project in a region near your users (e.g. `eu-west`). Click **Connect** and copy the **Session pooler** connection string (port **5432**). Don't use the Transaction pooler (port 6543): it stalls when Hub sends several queries at once, and pages hang.
2. In Supabase, **turn off the Data API** (Project Settings → Data API). Hub connects to Postgres directly and doesn't use it. If it stays on, Supabase's public anon key can read any table that doesn't have row-level security.
3. Apply the schema and create the first admin from your machine. Put the production values in front of each command, or keep them in `.env.local` and add `--live` (`npm run db:setup -- --live`). Values given in front of a command override both files. Check the `Database:` line each script prints before trusting it ran on production:

   ```bash
   DATABASE_URL='postgres://…:5432/postgres' npm run db:setup
   DATABASE_URL='postgres://…:5432/postgres' SITE_URL=https://hub.beamxsolutions.com \
     npm run create-admin -- you@beamxsolutions.com "Your Name"
   ```

   In PowerShell, set the values first instead. They last until you close that terminal:

   ```powershell
   $env:DATABASE_URL='postgres://…:5432/postgres'; $env:SITE_URL='https://hub.beamxsolutions.com'
   npm run db:setup
   npm run create-admin -- you@beamxsolutions.com "Your Name"
   ```

   Keep the printed link. It works for 3 days, once the domain is live.
4. In Resend, add `beamxsolutions.com`, create the DNS records it lists, and wait until it shows **Verified**. Then create an API key.
5. Create a Vercel project from this repo and set these environment variables:
   - `DATABASE_URL`: the Supabase **session** pooler string (port 5432). Set it for Production only, so preview deployments of other branches can't reach the live database.
   - `SITE_URL`: `https://hub.beamxsolutions.com`
   - `SESSION_SECRET`: a new long random value (`openssl rand -base64 48`). Don't reuse your local one.
   - `ENCRYPTION_KEY`: 32 random bytes, base64 (`openssl rand -base64 32`). It encrypts 2FA secrets and the Vault. Keep a copy somewhere safe and never change it: without it, every Vault entry is lost and every team member has to set up 2FA again.
   - `RESEND_API_KEY` and `EMAIL_FROM` (e.g. `Hub <hub@beamxsolutions.com>`)
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: for files attached to requests. Copy them from Supabase (Project Settings → API Keys; use the legacy `service_role` key). Hub creates its private `hub-attachments` bucket on the first upload. Without them, uploads on Vercel are refused.
   - optional `TEAM_ALERT_EMAILS`: extra addresses for new-request alerts
   - optional `INBOUND_EMAIL_DOMAIN` and `RESEND_WEBHOOK_SECRET`: let clients reply to request emails (see "Email replies" below)
   - optional `ANTHROPIC_API_KEY`: lets Claude turn weekly reports into suggested tasks (see "Weekly reports" below)
   - `CRON_SECRET`: a long random value (`openssl rand -base64 32`). Vercel sends it with the daily renewal-reminder job (`vercel.json`, 08:00 Lagos time); without it the job refuses to run.

   Don't set `DB_MAX_CONNECTIONS`, which is only for the local database. Set the Vercel function region (Settings → Functions) to match the Supabase region.
6. Add the domain `hub.beamxsolutions.com` in Vercel and create the CNAME record it asks for at your DNS provider.
7. Smoke test:
   1. Open the admin link and set your password.
   2. Invite a teammate and confirm the email arrives (check spam too).
   3. Create a test client and invite a second address of yours as its client user.
   4. As the client, open a request.
   5. As staff, reply, add an internal note and change the status. Check that the client sees the reply and the new status but never the note.
   6. Try forgot-password.
   7. Archive the test client when you're done.

Team members set up two-step sign-in (an authenticator app) the first time they sign in. If the only admin loses their phone and their recovery codes, run `npm run reset-2fa -- them@beamxsolutions.com` with the production `DATABASE_URL` in front.

### Backups (GitHub Actions)

`.github/workflows/backup.yml` copies Hub's database every night at 03:00 Lagos time, encrypts the copy and keeps it for 30 days under the repository's **Actions** tab. To turn it on:

1. Make a long random passphrase (`openssl rand -base64 32`) and keep a copy somewhere safe outside GitHub, e.g. a password manager. Without it the backups can't be opened.
2. In GitHub, open the repository's **Settings → Secrets and variables → Actions** and add two repository secrets:
   - `BACKUP_DATABASE_URL`: the same Supabase session pooler string as `DATABASE_URL` on Vercel.
   - `BACKUP_PASSPHRASE`: the passphrase.
3. Under **Actions → Database backup**, choose **Run workflow** once to check it works. GitHub emails you if a nightly run fails.

The backup covers every Hub table. It doesn't include files attached to requests (they stay in Supabase Storage) or `ENCRYPTION_KEY`. Without that key, a restored Vault and everyone's two-step sign-in can't be read, so keep it safe separately.

To restore, download the backup from the workflow run's **Artifacts**, unzip it, then:

```bash
gpg --decrypt hub-db-YYYY-MM-DD-HHMM.dump.gpg > hub.dump      # asks for the passphrase
pg_restore --no-owner --no-privileges --clean --if-exists -d "$DATABASE_URL" hub.dump
```

Restore into a new Supabase project first if you only need to look something up; `--clean` replaces the tables in the database you point it at.

### Tests

`npm run test:e2e` runs the end-to-end tests in `tests/e2e/` against a production build (`npx next build` first). It starts its own throwaway database, app and fake website, with emails and file storage switched off, so it never touches Supabase or Resend. Run some with `npm run test:e2e -- wiki uptime`. GitHub runs typecheck, build and every test on each push (`.github/workflows/ci.yml`).

### Uptime checks (cron-job.org)

Vercel's Hobby plan only runs its own scheduled jobs once a day, so a free [cron-job.org](https://cron-job.org) job calls Hub every 5 minutes instead:

1. Sign up at cron-job.org and choose **Create cronjob**.
2. URL: `https://hub.beamxsolutions.com/api/cron/uptime`. Schedule: every 5 minutes.
3. Under **Advanced → Headers**, add the header `Authorization` with the value `Bearer ` followed by your `CRON_SECRET` (the same value as on Vercel).
4. Save, then use **Test run**. A good response looks like `{"ok":true,"checked":…}`; `401` means the header doesn't match `CRON_SECRET`.
5. Turn on cron-job.org's own failure notifications, so you hear if the calls stop.

If no check has run for 15 minutes, the Uptime page in Hub shows a warning.

### Email replies (Resend receiving)

Clients can answer request emails (a team reply, a status change, a request logged for them) by replying, instead of signing in. Each person's copy has its own reply address, `reply+<request>-<person>-<signature>@<domain>`. When the reply arrives, Hub checks the address is genuine and the sender is a Hub user at that client. It skips out-of-office replies, cuts off the quoted email and adds the rest to the request, marked "By email". Attached files come along if Hub accepts their type. Admin → Settings shows whether email replies are on and what arrived. Team members still reply in Hub.

1. Use a **subdomain** just for replies, e.g. `reply.hub.beamxsolutions.com`, so BeamX's normal email is untouched. In Resend, add it under **Domains** and switch on **receiving** for it. Add the MX record Resend shows at your DNS provider and wait for it to verify.
2. In Resend, go to **Webhooks → Add endpoint**. URL: `https://hub.beamxsolutions.com/api/inbound-email`. Event: `email.received`. Copy the signing secret (`whsec_…`).
3. On Vercel, set `INBOUND_EMAIL_DOMAIN` to the subdomain and `RESEND_WEBHOOK_SECRET` to the signing secret, then redeploy.
4. Hub reads each reply through Resend's API with `RESEND_API_KEY`. If that key is limited to sending, create a full-access key and set it as `RESEND_RECEIVING_KEY`.
5. Test it: as staff, reply on the test client's request, then answer that email from the client's inbox. The reply should show up in Hub within a few seconds. If it doesn't, check Admin → Settings → Email replies and the webhook's delivery log in Resend.

Leave both variables unset to keep replies in Hub only. Emails then go out exactly as before.

### Status pages

Clients see their sites at **Status** in the portal: online or not right now, a bar for each of the last 90 days, and recent problems. Only sites set to show in the client's portal appear, and paused sites are hidden. A client can also have a **public status page** to share with their own customers, at `/status/<random link>`. It's off until staff turn it on from the client's page in Hub, or the client admin turns it on from their Status page. It shows site names and up/down history only, never addresses or error details. **New link** replaces the link, and the old one stops working. Archived clients' public pages are switched off.

### Weekly reports

Each team member writes a report every Monday at **Weekly reports**: what they did last week and what's next. A new report starts as a draft from Hub (work they finished or logged since the Monday before, and their open tasks as the backlog), and people can paste their usual Word or Google Docs report instead. Everyone on the team can read every report. On Monday mornings the daily job emails anyone who hasn't written theirs.

With `ANTHROPIC_API_KEY` set, the author or an admin can press **Suggest updates with Claude**. Claude (Opus 5.5) reads the report with the list of clients, team members and open tasks, and suggests new tasks (with an owner, client and due date), open tasks to mark done, and lines for clients' work logs. Nothing changes until someone applies a suggestion; each one can be edited first or dismissed. The report text is sent to Anthropic's API, so logins never belong in reports (Hub refuses text that looks like a password). Each run costs a few cents.

`db:setup` is safe to run again after pulling schema changes. Use it the same way, with the production `DATABASE_URL` in front of the command.

## Project layout

```
app/(auth)/        login, set-password (invite + reset), forgot-password, shared auth actions
app/team/          the BeamX side: dashboard, requests, tasks, clients, team members
app/portal/        the client side: overview, requests, work log, status, client admin's team page
app/status/        public status pages (no sign-in; off unless turned on per client)
app/account/       change password (both sides)
lib/               database access, sessions/auth, email, validation; one file per area
components/        layouts (TeamShell, PortalShell), forms, badges, thread, timeline
db/schema.sql      the whole schema; idempotent
scripts/           db-setup, local-db, create-admin, reset-2fa
middleware.ts      first gate: staff → /team, clients → /portal, everyone else → /login
```

## Beyond Phase 1

- **Phase 2:** two-step sign-in for staff, credentials Vault (AES-256-GCM, staff only, every reveal logged; Vault → Import adds logins from an .xlsx or .csv sheet, read by `lib/sheet.ts` with no spreadsheet library), renewals tracker with reminders, invoices with PDFs, team calendar, time tracking (off by default).
- **Phase 3:** file attachments on requests, monthly client reports, uptime monitoring, internal wiki.
- **Since then:** sign-in throttling, end-to-end tests and CI, nightly encrypted backups, error tracking, recurring tasks, maintenance plans with recurring invoices, "View as client", search, reply-time tracking, replying by email and client status pages.

Going live for the first time: follow [GO-LIVE.md](GO-LIVE.md).
