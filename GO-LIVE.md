# Going live

A one-time checklist for putting Hub on `hub.beamxsolutions.com` and bringing the team and clients onto it. The detailed steps for each item are in the README; this is the order to do them in. Tick items off as you go.

## 1. Before you start

- [ ] Make the production secrets and put each in BeamX's password manager **before** using it anywhere:
  - `SESSION_SECRET`: `openssl rand -base64 48`
  - `ENCRYPTION_KEY`: `openssl rand -base64 32`. Encrypts 2FA and the Vault. If it's lost, every Vault entry is gone and everyone sets up 2FA again. Never change it.
  - `CRON_SECRET`: `openssl rand -base64 32`
  - `BACKUP_PASSPHRASE`: `openssl rand -base64 32`
- [ ] `npm run typecheck`, `npx next build` and `npm run test:e2e` pass locally, and the latest CI run on GitHub is green.

## 2. Supabase

- [ ] New project, region near Lagos (e.g. `eu-west`).
- [ ] Copy the **Session pooler** string (port 5432), not the Transaction pooler.
- [ ] Turn **off** the Data API (Project Settings → Data API).
- [ ] Copy the project URL and the **service_role** key (Project Settings → API Keys; use the legacy `service_role` key, which Hub sends as a bearer token). These are for attachments. Hub creates its private `hub-attachments` bucket on the first upload.
- [ ] Run `db:setup` against it, then `create-admin` with `SITE_URL=https://hub.beamxsolutions.com` (README → Deploying, step 3). Keep the printed link.

## 3. Resend

- [ ] Add `beamxsolutions.com`, create the DNS records and wait for **Verified**.
- [ ] Create an API key.
- [ ] Optional, for email replies: add `reply.hub.beamxsolutions.com` with receiving on, add its MX record, then create the webhook to `/api/inbound-email` and copy the `whsec_…` secret (README → Email replies).

## 4. Vercel

- [ ] Import `BeamX-Solutions/hub`.
- [ ] Environment variables, **Production only**:
  - [ ] `DATABASE_URL` (session pooler)
  - [ ] `SITE_URL` = `https://hub.beamxsolutions.com`
  - [ ] `SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET`
  - [ ] `RESEND_API_KEY`, `EMAIL_FROM` = `Hub <hub@beamxsolutions.com>`
  - [ ] `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
  - [ ] optional: `TEAM_ALERT_EMAILS`, `INBOUND_EMAIL_DOMAIN`, `RESEND_WEBHOOK_SECRET` (and `RESEND_RECEIVING_KEY` if the main key is send-only)
  - [ ] **not** `DB_MAX_CONNECTIONS`
- [ ] Function region (Settings → Functions) matches the Supabase region.
- [ ] Add the domain `hub.beamxsolutions.com` and create its CNAME record.
- [ ] Check that the daily cron `/api/cron/renewals` shows under Settings → Cron Jobs.

## 5. Outside services

- [ ] cron-job.org: `/api/cron/uptime` every 5 minutes with `Authorization: Bearer <CRON_SECRET>`. **Test run** returns `{"ok":true,…}`. Failure notifications on.
- [ ] GitHub → Settings → Secrets → Actions: `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE`. Run **Database backup** once by hand.
- [ ] Practise a restore: download that backup, decrypt it and `pg_restore` it into a throwaway Supabase project (or the local database). Then delete the project.

## 6. Smoke test (as yourself)

- [ ] Open the admin link, set your password and set up 2FA. Save the recovery codes in the password manager.
- [ ] Admin → Settings: business details, bank details, "reply within" hours. Under Invoices, set **Next number** to follow your last Zoho invoice (INV-117 if that was INV-116). Leave time tracking off.
- [ ] Create a test client and invite a second address of yours as its client admin.
- [ ] As the client: open a request with an attachment. Check that the team alert email arrives.
- [ ] As staff: reply, add an internal note, change the status. Check that the client sees the reply, the status and the attachment, and **never** the note.
- [ ] If email replies are on: answer the staff-reply email from the client inbox and check it lands on the request ("By email").
- [ ] "View as client" from the client page shows what they see, with its forms disabled.
- [ ] Try forgot-password.
- [ ] Add a test uptime check and watch it go green within 5 minutes.
- [ ] Open the test client's **Status** page in "View as client". Turn on its public status page from the client's page, open the link in a private window, then turn it off.
- [ ] Create a draft invoice for the test client and check the PDF. Delete the draft, then set **Next number** back in Settings so the first real invoice gets the right number.
- [ ] Admin → Errors is empty.
- [ ] Archive the test client.

## 7. The team

- [ ] Invite each staff member. Each sets a password and 2FA on first sign-in. On their phone, mark `hub@beamxsolutions.com` as a VIP or important sender, so downtime emails notify even when other email is silenced.
- [ ] Move logins into the **Vault** (not the wiki, not chat). Remove the old copies once they're in.
- [ ] Run `npm run seed-wiki -- you@beamxsolutions.com` with the production `DATABASE_URL` in front (it skips pages that already exist), then fill the pages in.
- [ ] Use Hub internally for a week: the task board, recurring tasks, the calendar.

## 8. Client data

For each client:

- [ ] Client record and contacts, plus internal notes.
- [ ] Projects (URL, hosting, repo).
- [ ] Renewals: domains, SSL, hosting, with their real expiry dates.
- [ ] Uptime checks for each live site.
- [ ] Public status page, if the client wants one to share (off by default).
- [ ] Maintenance plan (recurring invoice) if they're on one. Check the next invoice date before saving.

## 9. Clients

- [ ] Start with one friendly client. Invite their client admin and walk them through sending a request.
- [ ] Fix whatever confuses them, then invite the rest.
- [ ] Tell clients that from now on, requests go through Hub (or by replying to Hub's emails).
- [ ] After the first month: publish each client's monthly report.

## After launch

- [ ] Weekly for the first month: check Admin → Errors, the backup runs in GitHub Actions, and the uptime "last check" time.
