# Relay

BeamX Solutions' client portal and team workspace, at **relay.beamxsolutions.com**.

- **Clients** sign in to send requests, talk to us on each request, follow progress, and see a log of the work we've done for them.
- **The BeamX team** sees every client, turns requests into tasks, assigns and schedules work on a shared board, keeps a backlog, and logs work.

Stack: Next.js 15 (App Router, server actions), Postgres (Supabase in production), Resend for email, hosted on Vercel.

## What's in Phase 1

| Area | What it does |
| --- | --- |
| Sign-in | Email + password. People are invited by link (no passwords are shared). Forgot-password emails a one-time link. Pausing someone or changing their role signs them out everywhere. |
| Roles | **Admin** (everything, including team members), **Staff** (requests, tasks, clients), **Client admin** (their company's requests, work log, and colleagues), **Client member** (requests and work log). |
| Requests | Clients (or staff, on a client's behalf) open requests. Each has a conversation thread. Staff can add **internal notes** the client never sees. Statuses: New → Accepted → In progress → Awaiting client → Done / Declined. A client reply on "awaiting client" or a closed request hands it back to the team automatically. |
| Tasks | A board (Backlog, To do, In progress, Review, Done) with assignee, due date, priority, client and request. Filter by person or client. Unassigned tasks can be taken with one click. Tasks can be internal (no client). |
| Work log | Finishing a client task adds it to the client's work log (unless unticked). Staff can also log one-off work ("Renewed SSL") as visible or team-only. |
| Clients | Contact details, internal notes, projects (URL, hosting, repo, notes), and portal users. Archiving a client blocks their sign-in. |
| Dashboard | New requests, your tasks, overdue tasks, and recent activity. |
| Email | New request and client reply → the team. Staff reply and status change → the client. Assignment → the assignee. Invites and resets. |

Every client-side page and action is scoped to the signed-in user's own client in the database query itself, so one client can never see another's data.

## Running it locally

```bash
npm install
cp .env.example .env.local        # then fill in SESSION_SECRET (any long random string)
npm run db:local                  # terminal 1: local Postgres (no install needed), port 5433
npm run db:setup                  # creates the tables
npm run create-admin -- you@beamxsolutions.com "Your Name"   # prints a link to set your password
npm run dev                       # terminal 2: http://localhost:3000
```

For local development, set `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres` and `DB_MAX_CONNECTIONS=1` in `.env.local`. The local database lives in `.local-db/` and can be deleted at any time to start fresh. Without `RESEND_API_KEY`, emails are not sent; their links are printed in the dev server log instead.

## Deploying (Vercel + Supabase)

1. Create a new Supabase project. Copy the **Transaction pooler** connection string (port 6543).
2. Run the schema against it once: put that string in `.env.local` as `DATABASE_URL`, remove `DB_MAX_CONNECTIONS`, then `npm run db:setup`.
3. Create the first admin: `npm run create-admin -- you@beamxsolutions.com "Your Name"`. Set `SITE_URL=https://relay.beamxsolutions.com` first so the printed link points at production.
4. Create a Vercel project from this repo and set these environment variables:
   - `DATABASE_URL`: the Supabase pooler string
   - `SITE_URL`: `https://relay.beamxsolutions.com`
   - `SESSION_SECRET`: a new long random value (`openssl rand -base64 48`)
   - `RESEND_API_KEY` and `EMAIL_FROM`, with `beamxsolutions.com` verified in Resend
   - optional `TEAM_ALERT_EMAILS`: extra addresses for new-request alerts
5. Add the domain `relay.beamxsolutions.com` in Vercel and create the CNAME record it asks for at your DNS provider.

`npm run db:setup` is safe to run again after pulling schema changes.

## Project layout

```
app/(auth)/        login, set-password (invite + reset), forgot-password, shared auth actions
app/team/          the BeamX side: dashboard, requests, tasks, clients, team members
app/portal/        the client side: overview, requests, work log, client admin's team page
app/account/       change password (both sides)
lib/               database access, sessions/auth, email, validation; one file per area
components/        layouts (TeamShell, PortalShell), forms, badges, thread, timeline
db/schema.sql      the whole schema; idempotent
scripts/           db-setup, local-db, create-admin
middleware.ts      first gate: staff → /team, clients → /portal, everyone else → /login
```

## Next phases

- **Phase 2:** credentials vault (AES-256-GCM, staff only, reveal audit log, mandatory 2FA for staff), calendar view, renewals tracker (domains, SSL, hosting) with reminders, time tracking, invoices.
- **Phase 3:** uptime monitoring, monthly client reports, internal wiki/SOPs, file attachments on requests.
