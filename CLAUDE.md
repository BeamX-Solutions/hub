# Hub: notes for Claude Code

BeamX Solutions' client portal and internal team workspace. Target domain: `hub.beamxsolutions.com`.
How to run and deploy: see README.md.

## Who it's for
- BeamX is a small agency: 3–5 staff, about 5–8 clients (expected to grow). Clients are mostly businesses whose sites/apps BeamX built and still hosts and maintains.
- Clients pay by invoice. Timezone and date formats: Africa/Lagos, en-GB.
- Client-facing wording should be plain and friendly. Clients see "Waiting on you" where the team sees "Awaiting client".

## Repo and deploy
- The product was first called Relay and renamed **Hub** on 2026-12-01. The local folder may still be called `relay`; the app itself should say Hub everywhere.
- GitHub: `BeamX-Solutions/hub` (private; renamed from `relay`, which GitHub redirects). The remote is named `beamx`, the branch is `main`.
- Hosting: the user deploys to Vercel themselves, with a separate Supabase project. Don't assume it is live.
- Commit or push only when asked.

## Stack and conventions
- Next.js 15 App Router with server actions; `postgres` (postgres.js v4) with raw SQL; zod 4; Resend for email. No ORM, no CSS framework (plain CSS in `app/globals.css`, light and dark themes).
- Patterns are borrowed from the sibling Velvet Palm project (`Documents/velvet-palm`): signed-cookie sessions, scrypt hashing, idempotent `db/schema.sql` applied by `npm run db:setup`.
- Data access lives in `lib/<area>.ts`. Server actions sit next to their pages in `actions.ts` and return `FormState` (`lib/forms.ts`). The UI uses `ActionForm` / `QuickForm` / `SubmitButton` from `components/forms.tsx`.
- Schema changes: edit `db/schema.sql` so it stays safe to re-run (`create ... if not exists`, `alter table ... add column if not exists`).

## Security rules (keep these)
- **Every exported function in a `'use server'` file is a public endpoint.** Each must start with `requireStaff()` / `requireAdmin()` / `requireClient()` (lib/auth.ts). The only exceptions are the public auth actions in `app/(auth)/actions.ts`. Helpers that must not be callable go in `lib/` (e.g. `lib/invites.ts`), never exported from an actions file.
- Client-side reads and writes must be scoped by `session.clientId` in the SQL itself (e.g. `getRequestForClient`). Never trust ids from the form.
- Internal comments (`request_comments.internal`) and `clients.notes` / `projects.notes` are never shown to clients. Only `activity.client_visible` entries appear in the client's work log.
- Access changes (pause, role, password) bump `users.session_epoch` to sign the person out everywhere.

## Local development
- `npm run db:local` starts PGlite on port 5433 (data in `.local-db/`, which is gitignored and safe to delete). It needs `DB_MAX_CONNECTIONS=1` in `.env.local` because the PGlite socket server mixes up concurrent connections.
- Without `RESEND_API_KEY`, emails are skipped and their links are logged to the dev server console.
- On Windows, don't run `next build` while `next dev` is using `.next` (file-lock errors). Stop dev and delete `.next` first.
- Verify changes with `npm run typecheck` and `next build`. For flows, submitting forms without JavaScript (Next.js progressive enhancement) works well for end-to-end checks.

## Roadmap
- **Phase 1 (done, 2026-12-01):** invite-link auth and roles (admin, staff, client_admin, client_member), requests with threads and internal notes, task board, clients and projects, activity/work log, dashboard, email notifications.
- **Phase 2:** credentials vault, built in-app (the user's decision): AES-256-GCM with the key in an environment variable, staff only, hidden by default, every reveal audit-logged, TOTP seeds supported. Mandatory staff 2FA is built (branch `phase2-2fa`): TOTP secrets are encrypted with `ENCRYPTION_KEY` via `lib/crypto.ts`, which the vault should reuse. Staff without 2FA get no session (`getSession`), and after the password step they hold only a short-lived `hub_pending` cookie until they enter a code. The vault is built too (branch `phase2-vault`, on top of 2FA): `lib/vault.ts`, `/team/vault`; secrets are decrypted only in `revealSecret`, which writes `credential_events` first. Also: calendar view, renewals tracker (domains, SSL, hosting) with reminders, time tracking, invoices (build from requests or logged hours, client sees and downloads a PDF, mark paid; Paystack/Stripe later).
- **Phase 3:** uptime monitoring, monthly client reports, internal wiki/SOPs, file attachments on requests (clients paste Drive links for now).

## Naming
- Don't use the name "Beacon": it is an existing BeamX tool being integrated with BeamX GDI.
