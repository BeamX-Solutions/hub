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
- Hosting: live at `https://hub.beamxsolutions.com` since 2026-12-06 (Vercel, separate Supabase project). Vercel deploys every push to `main`, so a push is a release. A change to `db/schema.sql` must be applied to production (`npm run db:setup` with the production `DATABASE_URL`, which the user runs) before or right after pushing it, or the pages that use it break. Say so whenever a commit touches the schema.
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
- Vault logins: admins see all; other staff only logins with `credentials.everyone` or a `credential_access` row for them. Every read goes through `canSee()` in `lib/vault.ts` (list, page, reveal, search, counts, access log), so pass the session as the viewer. Only admins change access.

## Local development
- `npm run db:local` starts PGlite on port 5433 (data in `.local-db/`, which is gitignored and safe to delete). It needs `DB_MAX_CONNECTIONS=1` in `.env.local` because the PGlite socket server mixes up concurrent connections.
- Without `RESEND_API_KEY`, emails are skipped and their links are logged to the dev server console.
- On Windows, don't run `next build` while `next dev` is using `.next` (file-lock errors). Stop dev and delete `.next` first.
- Verify changes with `npm run typecheck`, `npx next build` and `npm run test:e2e` (tests in `tests/e2e/`, which submit forms without JavaScript; the runner starts its own in-memory database, app and fake website with email and storage off). Add a test file for each new feature. GitHub runs all of this on every push.
- Starting a server by hand for testing: do it from Bash with empty values (`RESEND_API_KEY= SUPABASE_URL= …`). PowerShell can't set an empty variable, so Next.js would load the real ones from `.env.local`.

## Roadmap
- **Phase 1 (done, 2026-12-01):** invite-link auth and roles (admin, staff, client_admin, client_member), requests with threads and internal notes, task board, clients and projects, activity/work log, dashboard, email notifications.
- **Phase 2 (done):** staff 2FA (TOTP secrets encrypted with `ENCRYPTION_KEY` via `lib/crypto.ts`; staff without 2FA get no session, and after the password step hold only a short-lived `hub_pending` cookie). Credentials vault (`lib/vault.ts`, `/team/vault`): AES-256-GCM, staff only; secrets are decrypted only in `revealSecret`, which writes `credential_events` first. Renewals tracker with reminders (daily Vercel cron `/api/cron/renewals`), invoices in BeamX's Zoho layout with PDFs (fixed-price items, no Paystack/Stripe yet), team calendar. Time tracking exists but is off by default (Settings switch), since BeamX doesn't bill hourly.
- **Phase 3 (done):** file attachments on requests (Supabase Storage), monthly client reports (`lib/reports.ts`; published per client and month, client emailed once), uptime monitoring (`lib/uptime.ts`; cron-job.org calls `/api/cron/uptime` every 5 minutes with the `CRON_SECRET` bearer header, since Vercel Hobby crons are daily only), internal wiki (`lib/wiki.ts`, `/team/wiki`; Markdown rendered by `components/Markdown.tsx` into React elements, never HTML; every save kept in `wiki_revisions`; logins belong in the Vault, not the wiki).
- **After Phase 3 (done):** hardening (sign-in throttling in `auth_attempts`, `tests/e2e` + CI, nightly encrypted backups via GitHub Actions, error tracking in `app_errors` with Admin → Errors), recurring tasks (`lib/recurring.ts`, `task_schedules`) and maintenance plans that make recurring invoices (`lib/plans.ts`, `invoice_plans`). Both run from the daily cron (`/api/cron/renewals`).

- **Quick wins + email replies (done, 2026-12-02):** staff "View as client" (signed `hub_view_as` cookie; `clientPage()` returns a `preview` session, server actions still need a real client, the portal shell disables its forms), one search across the team side (`lib/search.ts`, `/team/search`, sidebar box), requests waiting on the team flagged after Settings → "reply within" hours (computed in `lib/requests.ts`; only a public staff comment counts as a reply), and clients replying by email (`lib/replies.ts`, `/api/inbound-email`; per-recipient signed Reply-To addresses, Resend receiving + signed webhook, off unless `INBOUND_EMAIL_DOMAIN` and `RESEND_WEBHOOK_SECRET` are set). Wiki `- [ ]` steps render as numbered lists (no checkboxes).

- **Status pages (done, 2026-12-06):** client Status page in the portal and optional public page per client (`lib/status.ts`, `/status/[token]`; `clients.status_token`, null = off; names and up/down history only, never addresses or errors). Downtime alerts stay email-only (SMS/WhatsApp through Termii was built and dropped as not worth the cost). Online payments (Paystack) are on hold.

- **Weekly reports (done, 2026-12-09):** `/team/weekly`, `lib/weekly.ts`. One Markdown report per person per week (`weekly_reports`, dated the Monday), draft built from their activity and open tasks, Monday reminder from the daily cron. Claude suggestions (`lib/report-ai.ts`, `@anthropic-ai/sdk`, Opus 5.5 with structured output, off unless `ANTHROPIC_API_KEY`) are stored in `report_suggestions` and change nothing until the author or an admin applies one. Without Claude, `lib/report-rules.ts` fills the same list on every save (Backlog lines no open task covers → new tasks, finished lines matching an open task → mark done; client from the `###` heading or the line, due date from "by 20 December"), and the report page has "Add a task" (2026-12-10). Reports and wiki pages are written in `components/DocEditor.tsx` (the wiki adds code buttons; `[[links]]` are saved unescaped; a page with something the editor can't show, such as a table, opens as plain text so nothing is lost; `components/Markdown.tsx` understands the `\*` escapes it writes) (TipTap with `@tiptap/markdown`, Word/Google Docs-style toolbar and page, Word list paste cleanup) but still saved as Markdown; without JavaScript it falls back to the plain textarea, which is what the e2e tests submit. No underline (Markdown has none). Obinna's longer-term aim: reports update project plans and assign work automatically (Hub has no project plans yet).

- **After the team demo (2026-12-10):**
  - Staff logging a request or replying are told who was emailed, and the request page warns when nobody at the client has a portal account to email. Failed sends are recorded in Admin → Errors without emailing about them (`recordError({ quiet: true })`).
  - Invoice emails attach the PDF.
  - Request replies, logged requests and invoices come from the staff member's own address when it is on `EMAIL_FROM`'s domain (otherwise "Name via BeamX Solutions Hub"), with a bcc to them. Client replies still go to Hub's signed Reply-To. Bare status emails are not copied to the sender.
  - Edits to client details and projects are logged in the client's team-only activity, with old and new values (notes named, not quoted).
  - Calendar events that aren't tasks (`calendar_events`, `lib/events.ts`, `/team/calendar/new`).
  - A private iCalendar feed per person (`/api/calendar/<token>`, only a SHA-256 hash of the token is stored in `users.calendar_token_hash`) for Zoho, Google or Outlook.
  - The e2e runner serves the app log at `<fake site>/applog`, so tests can check the `[email skipped: …]` lines (`emailLog()` in `tests/e2e/_helpers.mjs`).
  - Vault access per login (2026-12-10): "Everyone on the team" (the default; existing logins kept it) or only admins plus the people an admin ticks. Staff can add a login only admins and they can see. Access changes are in the access log.
  - Several people per task (2026-12-10): `task_assignees` holds everyone; `tasks.assignee_id` mirrors the first person (kept in step by `setAssignees()` in `lib/tasks.ts`, so write assignees only through it, or add the `task_assignees` row yourself as `lib/recurring.ts` does). Filters, "My tasks", the sidebar count, weekly drafts and the calendar feed look in `task_assignees`. Recurring tasks, tasks from requests and report suggestions still take one person.
  - A ClickUp sync was discussed but is on hold until the team asks for it.

- **Project plans, step 1 (2026-12-11):** each project has a page (`/team/projects/[id]`) with a plan: ordered milestones (`milestones`, `lib/milestones.ts`) with a target date and description. Tasks can belong to a project and one of its milestones (`tasks.project_id`, `tasks.milestone_id`; the task form's "Project" picker sends `p:<id>` or `m:<id>`, and the project's client always wins). A milestone is done only when someone marks it (`completed_at`); "in progress" comes from its tasks, and when all its tasks are done the page asks whether to mark it done. Deleting a milestone keeps its tasks on the project. Marking done/reopening goes in the client's team-only activity.
- **Project plans, step 2 (2026-12-11):** plan templates (`lib/plan-templates.ts`, `plan_templates` / `plan_template_milestones` / `plan_template_tasks`, `/team/projects/templates`). "Save as template" on a project's plan (new, or replacing one) keeps milestones, descriptions, task titles and target dates as days after the plan's earliest milestone was made; using one (on the project page, or when adding a project on the client page) appends its milestones with dates counted from a chosen start date and puts its tasks in the backlog, unassigned. The dashboard lists open milestones due in the next 2 weeks, overdue ones included (`milestonesDue()`).
- **Project plans, step 3 (2026-12-11):** clients see plans in the portal (`/portal/projects`, "Your projects" on the overview; `clientPlans()` scoped by client in the SQL): active projects' milestones with "Show to the client" ticked (`milestones.show_to_client`, default on; hidden ones are labelled "Team only", and templates keep the switch). Only names, descriptions, target/finish dates and state (Done / In progress / Coming up), never tasks or people. Marking a visible milestone done adds a client-visible `milestone_done` entry ("<project>: <milestone> finished") to the work log and monthly report; "Email <client>" beside Mark done emails their portal users, with what's next. Hidden milestones and reopening stay team-only. Still to come: 4) weekly-report suggestions about milestones and who should take new tasks (suggestions only).

## Naming
- Don't use the name "Beacon": it is an existing BeamX tool being integrated with BeamX GDI.
