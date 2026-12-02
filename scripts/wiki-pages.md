=== Start here: how BeamX uses Hub | Using Hub | pinned
Hub is where BeamX runs client work: requests, tasks, renewals, uptime, invoices and reports, plus each client's portal. This page is the map. Each part has its own page.

## Who sees what
- **The team** (admins and staff) sees everything under the BeamX team sidebar.
- **Clients** see their own portal only: their requests, the replies we send, their work log, sites, renewals, invoices and published reports.
- Clients **never** see internal notes on requests, client or project notes, the Vault, the wiki, tasks, or anything about other clients.

## The parts of Hub
- **Dashboard**: new requests, your tasks, overdue and unassigned work, renewals due, and a red notice if a site is down.
- **Requests**: what clients ask for. See [[Handling a client request]].
- **Tasks**: the team's work board. See [[Tasks and the board]].
- **Calendar**: task due dates, renewals and invoice due dates on one calendar.
- **Reports**: one report per client per month. See [[Monthly client reports]].
- **Invoices**: see [[Invoicing a client]].
- **Clients**: each client's projects, portal users, sites, renewals, wiki pages and work log.
- **Renewals**: see [[Renewals: domains, SSL and hosting]].
- **Uptime**: see [[When a site goes down]].
- **Vault**: logins and keys. See [[Using the Vault]].
- **Wiki**: this. Procedures, how-tos and client setup notes.
- **Admin** (admins only): Team members, Settings and Errors. See [[Adding or removing a team member]] and [[Running Hub: hosting, settings and scheduled jobs]].

## Habits that keep Hub useful
- [ ] Reply to clients in Hub, not on WhatsApp or email, so the history stays in one place.
- [ ] Log work the client should know about. See [[Logging work clients can see]].
- [ ] Keep every login in the Vault, never in the wiki, chat or email.
- [ ] Write down anything you had to work out twice, as a wiki page.

=== Handling a client request | Using Hub | pinned
How a client request moves from "New" to "Done". Clients send requests from their portal; the team can also open one for them (Requests → New request), e.g. after a phone call.

## The statuses
- **New**: just arrived. The team gets an email.
- **Accepted**: we've seen it and will do it.
- **In progress**: someone is working on it.
- **Awaiting client**: we need something from them. The client sees this as **Waiting on you**, and their portal highlights it.
- **Done**: finished.
- **Declined**: we won't do it (out of scope, duplicate). Always say why in a reply.

## Steps
- [ ] Open the request within one working day and set it to **Accepted** (or reply with questions and set **Awaiting client**).
- [ ] If it needs real work, add a task from the request page (**Add task**) so it lands on the board with a link back. See [[Tasks and the board]].
- [ ] Reply as you go. Each reply emails the client. You can change the status in the same step as a reply.
- [ ] When it's finished, reply with what you did (plainly, see [[Writing to clients]]) and set **Done**.

## Replies and internal notes
- A normal reply is emailed to the client and shows in their portal.
- Tick **Internal note** for anything the client must not see: costs, blame, notes for teammates. Internal notes and their files are never shown to the client.
- Files: up to 4 MB in total per message. For anything bigger, paste a Google Drive link.

## Good practice
- One request, one job. If a client lists five things, reply asking whether to split them, or make separate tasks.
- If it will take more than a few days, tell them roughly when.
- Never paste a password into a reply. Share access another way and keep the login in the Vault.

=== Writing to clients | Using Hub
How BeamX sounds in replies, report notes and emails. Clients are business owners, not developers.

## Tone
- Plain and friendly. Short sentences. No jargon: "the site was slow because the server was full", not "disk I/O saturation".
- Say what happened, what we did, and what (if anything) they need to do.
- Own mistakes simply: "That was our error. It's fixed, and we've added a check so it doesn't happen again."
- British spelling and dates: 3 December 2026, not 12/3/2026. Times in Lagos time.

## Examples
- Instead of "Deployed hotfix to prod", write: "The contact form works again. Messages now arrive in your inbox."
- Instead of "Blocked on client", write: "Could you send us the new logo as a PNG? We'll add it as soon as it arrives." (and set the request to Awaiting client)

## Words to avoid
- "Just", "simply", "obviously": what is simple for us often isn't for them.
- Internal names for tools or servers, unless the client already uses them.

=== Tasks and the board | Using Hub
The task board is the team's to-do list. Clients don't see tasks.

## Columns
- **Backlog**: ideas and later work. Doesn't count as "your open tasks".
- **To do**: ready to start.
- **In progress**: someone is on it.
- **Review**: done, needs a second look.
- **Done**.

## Making tasks
- From a request: **Add task** on the request page links the two.
- Directly: Tasks → New task. Give it a client if it's client work, a due date if there is one, and an owner.
- Unassigned tasks show on the dashboard. Use **Take it** to assign one to yourself.

## Recurring tasks
For maintenance that comes round again (plugin updates, backup checks, quarterly reviews): **Tasks → Recurring → New recurring task**. Choose how often it repeats, the next due date and how many days before it the task should appear on the board. The person assigned gets an email when it does. Link the wiki procedure in its notes.

## Showing finished tasks to the client
Client tasks have a box, ticked by default: **When done, show it in the client's work log**. When the task moves to Done, it appears in their work log and in their monthly report (e.g. "New menu page added"). Untick it for internal chores the client doesn't need to hear about. See [[Logging work clients can see]].

=== Logging work clients can see | Using Hub
Clients judge us by what they can see. The work log in their portal, and the "Work done" part of their monthly report, come from three places:
- Client tasks that move to Done with **show it in the client's work log** ticked (the default).
- Renewals marked as renewed (for renewals the client can see).
- Work logged by hand on the client's page.

## Logging work by hand
For work that wasn't a task, e.g. "Checked backups", "Updated WordPress plugins", "Renewed SSL certificate":
- [ ] Open the client in Hub.
- [ ] Type a short summary in **Log work done**, and a detail line if useful.
- [ ] Leave **Show in the client's work log** ticked, or untick it for team-only entries.

## What's worth logging
- Maintenance they'd never notice: updates, backups, security fixes, speed improvements.
- Anything that took real time, even if it was small to describe.
- Write it the way you'd say it to the client. See [[Writing to clients]].

=== Onboarding a new client | Clients | pinned
Everything to set up when a new client signs on, so nothing is missed later.

## In Hub
- [ ] **Clients → Add client**: name, main contact and team-only notes.
- [ ] Add their **projects** (e.g. "Website", "Booking app") on the client page.
- [ ] **Invite their main contact** from the client page as **Client admin**. They get an email link to choose a password (it works for 7 days). Client admins can invite their own colleagues from the portal; **Client members** can send requests and see the work log, but can't invite anyone.
- [ ] Add their **renewals**: domain, SSL, hosting, email, with expiry dates. See [[Renewals: domains, SSL and hosting]].
- [ ] Add their **sites** to Uptime. See [[When a site goes down]].
- [ ] Put every login for their accounts in the **Vault** under their name. See [[Using the Vault]].
- [ ] Write a **setup note** in the wiki: use **New page** on the Wiki card on their client page (it starts from the client setup template).

## With the client
- [ ] Tell them to expect the invite email (and to check spam).
- [ ] Show them how to send a request, and that replies come by email but live in the portal.
- [ ] Agree how billing works; invoices arrive by email and in their portal.

=== When a client leaves | Clients
Steps when a client stops working with BeamX, or moves their hosting away.

## Steps
- [ ] Finish or decline their open requests, with a reply explaining.
- [ ] Make sure every invoice is paid or voided.
- [ ] Hand over access they're entitled to (domains, hosting), then update or remove those logins in the Vault.
- [ ] **Renewals**: open each one and use **Stop tracking**, so the team stops getting reminders.
- [ ] **Uptime**: pause or delete their sites.
- [ ] Publish their last monthly report if they're used to getting one.
- [ ] Set the client's status to **Archived** on their client page. Their portal users can no longer sign in. Their history stays in Hub.
- [ ] Add a line to their wiki setup note: when they left and where things went.

## Paused vs archived
- **Paused**: for clients on hold. Nothing changes for them; they can still sign in.
- **Archived**: they've left. Their users can't sign in and they drop out of lists and reports.

=== Monthly client reports | Clients
Each client gets a monthly report in their portal: work done, requests, sites, renewals coming up and invoices. Hub builds it from what's already recorded; the team adds a short note and publishes it.

## Each month
- [ ] On the **1st**, the team gets an email that last month's reports are ready.
- [ ] Open **Reports**. It starts on last month and lists every active client.
- [ ] Open each client's report and read it as the client would.
- [ ] Missing something? Log it on the client page (see [[Logging work clients can see]]); it appears in the report straight away.
- [ ] Write the **note**: two to four friendly sentences on the month and what's next. See [[Writing to clients]].
- [ ] **Save and publish**. It appears in their portal and their portal users get one email.

## Good to know
- Publishing emails the client **once** per report. Saving changes later ("Save and update") or unpublishing and publishing again sends no new email.
- **Unpublish** takes it out of their portal.
- Only client-visible work appears. Internal notes and team-only work never do.
- "Print or save as PDF" on the report gives a clean printout, e.g. for a client meeting.

## A good note
> A busy month: the new menu page went live and we renewed your SSL certificate, so your site stays secure. Next month we'll start on the online booking form.

=== Invoicing a client | Clients
BeamX bills fixed prices (no hourly billing). Invoices are numbered INV-117, INV-118 and so on, and use the same layout as our Zoho invoices.

## Before the first invoice
- [ ] An admin fills in **Settings**: business phone, email and website, bank details, the next invoice number, default terms and notes. These print on every invoice.

## Steps
- [ ] **Invoices → New invoice**: pick the client, issue date, due date and terms.
- [ ] Add one line per item: description, quantity and price (e.g. "Website maintenance, December 2026", 1 × 50,000).
- [ ] Check it, then **Send**. The client's portal users get an email and it appears in their portal, where they can download the PDF. Sent invoices get the next number.
- [ ] When money arrives, **Record payment** with the amount and date. Part payments are fine; the invoice is marked **Paid** when the balance reaches zero.

## Plans: invoices that repeat
For maintenance and hosting, set up a **plan** instead of invoicing by hand: **Invoices → Plans → New plan**.
- [ ] Pick the client, name the plan (e.g. "Website care plan") and write what it includes. The client sees this in their portal.
- [ ] Choose how often to bill (monthly, quarterly, yearly), the next invoice date and when payment is due.
- [ ] Add the lines to bill. Write {period} in a line and each invoice shows the period, e.g. "Website care plan, December 2026".
- [ ] Leave **Send each invoice automatically** unticked to get a draft to check first (the team is emailed), or tick it once you trust the plan.
Pause a plan while a client is on hold.

## Fixing mistakes
- A draft can be edited or deleted.
- A sent invoice can't be deleted. **Void** it (only if unpaid) and send a corrected one.

=== Renewals: domains, SSL and hosting | Clients
Hub tracks everything that expires, for clients and for BeamX, and reminds the team before it does.

## Reminders
The team gets an email 30, 14, 7 and 1 day before something expires, and once it has expired. The Renewals link in the sidebar shows how many are expired or due within 14 days.

## Adding one
- [ ] **Renewals → Add renewal**: whose it is (a client or BeamX's own), what it is (domain, SSL, hosting, email, software), its name (e.g. acmeltd.ng), the expiry date, provider and cost.
- [ ] Tick **Renews automatically** if it does, so we know to check rather than pay.
- [ ] Leave **Show it in the client's portal** ticked for client renewals. They also appear in the client's monthly report when they're coming up.

## When you've renewed it
- [ ] Open it and use **Mark renewed** with the new expiry date (it suggests a year on). Reminders start again from the new date, and the client's work log shows it was renewed.

## When we stop managing it
Use **Stop tracking** (e.g. the client moved their domain). No more reminders; the history stays.

=== When a site goes down | Clients | pinned
Hub checks every monitored site every 5 minutes. A site counts as down after two failed checks in a row; the team gets an email when it goes down and another when it's back up.

## When the "Down" email arrives
- [ ] Open the site in Hub (the email links to it). The error says what kind of failure it is:
  - "No response within 10 seconds" or "Connection refused": the server or hosting is down or overloaded.
  - "The domain doesn't resolve (DNS)": a DNS problem, or the domain expired. Check Renewals.
  - "SSL certificate problem" or "expired": the certificate needs renewing.
  - "HTTP 500" or "HTTP 503": the site's code or database is failing.
  - "… is missing from the page": the page loads but is broken (e.g. a blank page or a database error).
- [ ] Say in the team chat that you're on it, so two people don't work on it at once.
- [ ] Fix it, or contact the host. Logins are in the Vault.
- [ ] Use **Check now** after a fix to confirm it's back up.
- [ ] If the client is likely to have noticed (more than about 15 minutes, or during business hours), tell them in plain words what happened. See [[Writing to clients]].
- [ ] Log what you did on the client's page so it appears in their work log.

## Planned work
Before a migration or planned downtime, **Pause monitoring** on the site. No checks, no alerts, and the client doesn't see it in their portal. Resume when you're done.

## Adding a site
**Uptime → Monitor a site**. Add a word that should appear on the page (e.g. the business name) to catch pages that load but are broken. Leave "Show its status in the client's portal" ticked for client sites.

## SSL warnings
If a site's certificate is within 14 days of expiring, the team gets an email. Auto-renewal has probably failed, so renew it manually.

=== Using the Vault | Team & access
The Vault holds every login, API key and two-step code for BeamX and our clients. It is encrypted, staff-only, and every time someone reveals a secret it is recorded.

## Rules
- Every login lives in the Vault. Never in the wiki, chat, email, a request reply, or a notes app.
- Reveal a secret only when you need it, then close it.
- When a password changes, update the Vault entry the same day.
- In the wiki, write "login in the Vault" instead of the details. (The wiki refuses pages that look like they contain a password.)

## Adding a login
- [ ] **Vault → Add login**: choose the client (or BeamX), give it a clear name (e.g. "Acme · Hosting control panel"), the URL, username and password.
- [ ] If the account uses an authenticator app, add its setup key: Hub then shows the current 6-digit code, so the whole team can sign in without one person's phone.

## Audit
**Vault → Access log** shows who revealed what and when. Admins should glance at it monthly.

=== Adding or removing a team member | Team & access
Admins manage the team under **Admin → Team members** in the sidebar.

## Adding someone
- [ ] **Admin → Team members → Invite**: their name, work email and role. **Staff** can do everything except manage team members and Settings; **Admin** can do those too.
- [ ] They get an email link (it works for 7 days) to choose a password.
- [ ] On first sign-in they must set up two-step sign-in with an authenticator app, and save their recovery codes.
- [ ] Show them [[Start here: how BeamX uses Hub]].

## When someone leaves
- [ ] **Pause** their account in Admin → Team members. They are signed out everywhere immediately.
- [ ] Change any shared passwords they knew (check **Vault → Access log** for what they revealed recently) and update the Vault.
- [ ] Reassign their open tasks.

## Changing a role
Changing someone's role, pausing them or resetting their password signs them out on every device, so the change takes effect at once.

=== Two-step sign-in problems | Team & access
Every team member signs in with a password and a 6-digit code from an authenticator app.

## "The code doesn't work"
- Check the phone's clock is set automatically. Codes depend on the time.
- After 5 wrong codes, sign-in is locked for 15 minutes.

## Lost phone
- You can sign in with one of your **recovery codes** in place of the 6-digit code.
- To move to a new phone, ask an admin to use **Reset two-step sign-in** next to your name in Admin → Team members. You set it up again at your next sign-in.
- Keep recovery codes somewhere safe. Your Account page shows how many are left and can create a new set.
- If the **only admin** is locked out, someone with access to the production database runs the reset script described in [[Running Hub: hosting, settings and scheduled jobs]].

=== Running Hub: hosting, settings and scheduled jobs | Hub admin
How Hub itself is run. For admins.

## Where it lives
- **App**: Vercel, at hub.beamxsolutions.com. Code: the private GitHub repository BeamX-Solutions/hub; pushing to the main branch deploys.
- **Database and file storage**: Supabase.
- **Email**: Resend, sending from the address set in Vercel.
- All keys and passwords for these accounts: in the Vault.

## Environment variables (Vercel)
- DATABASE_URL, SITE_URL, SESSION_SECRET, ENCRYPTION_KEY, RESEND_API_KEY, EMAIL_FROM, CRON_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. The README explains each one.
- **Never change ENCRYPTION_KEY.** It encrypts the Vault and everyone's two-step sign-in. Without the same key, the Vault can't be read and the whole team must set up two-step sign-in again. Keep a copy somewhere safe outside Vercel.

## Scheduled jobs
- **Daily at 08:00 Lagos time** (Vercel Cron): renewal reminders, and on the 1st the monthly reports email.
- **Every 5 minutes** (cron-job.org): uptime checks. It calls hub.beamxsolutions.com/api/cron/uptime with an Authorization header of "Bearer" followed by the CRON_SECRET. If it stops, the Uptime page shows a warning after 15 minutes, and cron-job.org emails its failure notices.

## After a code update that changes the database
Run the database setup command (npm run db:setup) against the production database before or right after deploying. It is safe to run more than once.

## Backups
Every night at 03:00 Lagos time, GitHub copies Hub's database, encrypts it and keeps it for 30 days (repository → Actions → Database backup). The passphrase is in the Vault. Attached files and ENCRYPTION_KEY are not in the backup. The README explains how to restore.

## When something breaks
Admins get an email when Hub hits an error, and **Admin → Errors** lists them with how often they happened. Mark an error fixed once it's dealt with; if it comes back, it reopens and emails again.

## Settings (admins)
Business details and bank details for invoices, invoice numbering, default invoice notes and terms, and optional features. Time tracking is switched off because BeamX bills fixed prices.

## Emergency: the only admin is locked out
With the production DATABASE_URL in front, run: npm run reset-2fa -- their-email. They set up two-step sign-in again at their next sign-in.

=== Draft: How we deploy a client site | Procedures
**This page is a draft.** Hub can't know BeamX's deploy process, so answer the questions below, replace them with the real steps, and remove this line.

## What this is for
Getting a change live on a client's site safely.

## Questions to answer
- Where are client sites hosted (Vercel, cPanel, a VPS, something else)? Does it differ by client?
- Where is the code (GitHub organisation, which repositories)?
- Is there a staging copy? How do changes get there and get checked?
- What goes live automatically on a push, and what is done by hand?
- How do you take a backup before a risky change, and how do you restore it?
- Who is allowed to deploy, and at what times (e.g. not on Friday evenings)?

## Steps (replace with the real ones)
- [ ] Take a backup
- [ ] Deploy to staging and check it
- [ ] Deploy live
- [ ] Check the site, and use **Check now** on its Uptime page
- [ ] Log the work for the client (see [[Logging work clients can see]])

## When it goes wrong
- How to roll back:

=== Draft: Setting up a new client website | Procedures
**This page is a draft.** Answer the questions, turn them into steps, and remove this line.

## Questions to answer
- Which stack do we use for which kind of site (e.g. WordPress, Next.js)?
- Who registers the domain, and in whose name? Where is DNS managed?
- Which hosting plan do we choose, and who pays for it?
- How is email set up for the client's domain?
- What goes into every site by default (analytics, backups, security, contact form, SSL)?

## Steps (replace with the real ones)
- [ ] Register or connect the domain, and add it to Renewals
- [ ] Set up hosting, and add it to Renewals
- [ ] Put every login in the Vault
- [ ] Build and launch
- [ ] Add the site to Uptime
- [ ] Write the client's setup note: see [[Onboarding a new client]]
