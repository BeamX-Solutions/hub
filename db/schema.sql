-- Hub: BeamX client portal and internal workspace (Phase 1)
-- Safe to run more than once.

-- Clients we work for.
create table if not exists clients (
  id            serial primary key,
  name          text not null,
  contact_name  text,
  contact_email text,
  phone         text,
  website       text,
  notes         text,                         -- internal only, never shown to the client
  status        text not null default 'active' check (status in ('active', 'paused', 'archived')),
  created_at    timestamptz not null default now()
);

-- Sites, apps and other things we look after for a client.
create table if not exists projects (
  id          serial primary key,
  client_id   int not null references clients(id) on delete cascade,
  name        text not null,
  url         text,
  hosting     text,                           -- e.g. "Vercel + Supabase", "cPanel on Truehost"
  repo_url    text,
  notes       text,                           -- internal only
  status      text not null default 'active' check (status in ('active', 'archived')),
  created_at  timestamptz not null default now()
);
create index if not exists projects_client on projects (client_id);

-- Everyone who can sign in. Staff have no client; client users always belong to exactly one client.
create table if not exists users (
  id             serial primary key,
  email          text not null,
  name           text not null,
  kind           text not null check (kind in ('staff', 'client')),
  role           text not null check (role in ('admin', 'staff', 'client_admin', 'client_member')),
  client_id      int references clients(id) on delete cascade,
  password_hash  text,                        -- null until they accept their invite
  active         boolean not null default true,
  session_epoch  int not null default 0,      -- bump to sign this person out everywhere
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  check ((kind = 'staff' and client_id is null and role in ('admin', 'staff'))
      or (kind = 'client' and client_id is not null and role in ('client_admin', 'client_member')))
);
create unique index if not exists users_email on users (lower(email));
create index if not exists users_client on users (client_id);

-- One-time links for accepting an invite or resetting a password. Only a hash of the token is stored.
create table if not exists password_tokens (
  token_hash  text primary key,
  user_id     int not null references users(id) on delete cascade,
  purpose     text not null check (purpose in ('invite', 'reset')),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists password_tokens_user on password_tokens (user_id);

-- Something a client (or staff on their behalf) wants done.
create table if not exists requests (
  id           serial primary key,
  client_id    int not null references clients(id) on delete cascade,
  project_id   int references projects(id) on delete set null,
  title        text not null,
  body         text not null default '',
  status       text not null default 'new'
               check (status in ('new', 'accepted', 'in_progress', 'awaiting_client', 'done', 'declined')),
  priority     text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  created_by   int references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  closed_at    timestamptz
);
create index if not exists requests_client on requests (client_id, status);
create index if not exists requests_status on requests (status, updated_at desc);

-- The conversation on a request. Internal comments are visible to staff only.
create table if not exists request_comments (
  id          serial primary key,
  request_id  int not null references requests(id) on delete cascade,
  author_id   int references users(id) on delete set null,
  body        text not null,
  internal    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists request_comments_request on request_comments (request_id, created_at);

-- Team work items: from a client request, for a client, or purely internal (backlog, to-dos).
create table if not exists tasks (
  id              serial primary key,
  title           text not null,
  description     text not null default '',
  status          text not null default 'todo' check (status in ('backlog', 'todo', 'in_progress', 'review', 'done')),
  priority        text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_id     int references users(id) on delete set null,
  client_id       int references clients(id) on delete cascade,
  request_id      int references requests(id) on delete set null,
  due_on          date,
  show_to_client  boolean not null default true,  -- when done, list it in the client's activity log
  created_by      int references users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  completed_at    timestamptz,
  completed_by    int references users(id) on delete set null
);
create index if not exists tasks_status on tasks (status, due_on);
create index if not exists tasks_assignee on tasks (assignee_id, status);
create index if not exists tasks_client on tasks (client_id);
create index if not exists tasks_request on tasks (request_id);

-- Everyone assigned to a task. tasks.assignee_id mirrors the first of them (kept for older code and the "Take it" check).
create table if not exists task_assignees (
  task_id     int not null references tasks(id) on delete cascade,
  user_id     int not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists task_assignees_user on task_assignees (user_id);
insert into task_assignees (task_id, user_id)
  select id, assignee_id from tasks where assignee_id is not null
  on conflict do nothing;

-- A timeline of what happened. client_visible entries form the client's "work done" log.
create table if not exists activity (
  id              serial primary key,
  client_id       int references clients(id) on delete cascade,
  actor_id        int references users(id) on delete set null,
  kind            text not null,              -- request_created, request_status, task_done, work_logged, ...
  summary         text not null,
  request_id      int references requests(id) on delete set null,
  task_id         int references tasks(id) on delete set null,
  client_visible  boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists activity_client on activity (client_id, created_at desc);
create index if not exists activity_recent on activity (created_at desc);

-- ---- Phase 2: two-step sign-in (TOTP). Required for staff. ----
-- totp_secret is encrypted with ENCRYPTION_KEY (lib/crypto.ts). It is set when setup starts and
-- only counts once totp_enabled_at is set. totp_last_step stops a code from being used twice.
alter table users add column if not exists totp_secret      text;
alter table users add column if not exists totp_enabled_at  timestamptz;
alter table users add column if not exists totp_last_step   bigint;
alter table users add column if not exists totp_failures    int not null default 0;
alter table users add column if not exists totp_locked_until timestamptz;

-- One-time recovery codes for when someone loses their phone. Only a hash is stored.
create table if not exists recovery_codes (
  id         serial primary key,
  user_id    int not null references users(id) on delete cascade,
  code_hash  text not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists recovery_codes_user on recovery_codes (user_id);

-- Row-level security on every table, with no policies. Supabase's Data API (the anon and
-- authenticated roles) then sees no rows even if the API is switched on. Hub is not affected:
-- it connects as the tables' owner (postgres, which also has BYPASSRLS), and RLS doesn't apply
-- to owners unless forced. New tables must be added here too. Safe to re-run.
alter table clients          enable row level security;
alter table projects         enable row level security;
alter table users            enable row level security;
alter table password_tokens  enable row level security;
alter table requests         enable row level security;
alter table request_comments enable row level security;
alter table tasks            enable row level security;
alter table activity         enable row level security;
alter table recovery_codes   enable row level security;

-- ---- Phase 2: credentials vault (team only) ----
-- Logins BeamX keeps for clients (or for itself, when client_id is null).
-- password, totp_secret and notes are encrypted with ENCRYPTION_KEY (lib/crypto.ts) and only
-- decrypted when a team member clicks Reveal, which is written to credential_events first.
create table if not exists credentials (
  id           serial primary key,
  client_id    int references clients(id) on delete cascade,      -- null = BeamX's own account
  project_id   int references projects(id) on delete set null,
  label        text not null,
  category     text not null default 'other'
               check (category in ('hosting', 'domain', 'cms', 'email', 'database', 'analytics', 'social', 'payment', 'other')),
  url          text,
  username     text,
  password     text,                                              -- encrypted
  totp_secret  text,                                              -- encrypted
  notes        text,                                              -- encrypted
  created_by   int references users(id) on delete set null,
  updated_by   int references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  archived_at  timestamptz
);
create index if not exists credentials_client on credentials (client_id);

-- Who looked at or changed which login, and when. Kept even if the login is deleted (label is copied).
create table if not exists credential_events (
  id             serial primary key,
  credential_id  int references credentials(id) on delete set null,
  user_id        int references users(id) on delete set null,
  action         text not null check (action in ('reveal_password', 'reveal_notes', 'view_code', 'created', 'updated', 'archived', 'restored', 'deleted')),
  label          text not null,
  created_at     timestamptz not null default now()
);
create index if not exists credential_events_credential on credential_events (credential_id, created_at desc);
create index if not exists credential_events_recent on credential_events (created_at desc);

alter table credentials        enable row level security;
alter table credential_events  enable row level security;

-- ---- Phase 2: renewals tracker ----
-- Domains, SSL certificates, hosting plans and other things that expire. client_id null = BeamX's own.
create table if not exists renewals (
  id                 serial primary key,
  client_id          int references clients(id) on delete cascade,
  project_id         int references projects(id) on delete set null,
  kind               text not null default 'domain'
                     check (kind in ('domain', 'ssl', 'hosting', 'email', 'software', 'other')),
  name               text not null,                          -- e.g. "acmeltd.ng"
  provider           text,                                   -- e.g. "Truehost"
  expires_on         date not null,
  auto_renew         boolean not null default false,
  cost               numeric(12, 2),
  currency           text not null default 'NGN',
  notes              text,                                   -- team only
  visible_to_client  boolean not null default true,          -- listed in the client's portal
  last_renewed_on    date,
  stopped_at         timestamptz,                            -- no longer tracked (cancelled, moved away)
  created_by         int references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists renewals_due on renewals (expires_on) where stopped_at is null;
create index if not exists renewals_client on renewals (client_id);

-- Which reminder went out for which expiry date, so each stage (30/14/7/1 days, expired) is sent once.
create table if not exists renewal_reminders (
  renewal_id  int not null references renewals(id) on delete cascade,
  expires_on  date not null,
  stage       int not null,                                   -- days before expiry; 0 = expired
  sent_at     timestamptz not null default now(),
  primary key (renewal_id, expires_on, stage)
);

alter table renewals           enable row level security;
alter table renewal_reminders  enable row level security;

-- ---- Design pass: an optional second line on work-log entries (e.g. "Routine maintenance") ----
alter table activity add column if not exists detail text;

-- ---- Phase 2: time tracking ----
-- Time a team member spent, optionally on a client, project and task. client_id null = internal work.
-- invoice_id is filled in once the time is billed (invoices come next); billed entries are then locked.
create table if not exists time_entries (
  id          serial primary key,
  user_id     int not null references users(id) on delete cascade,
  client_id   int references clients(id) on delete cascade,
  project_id  int references projects(id) on delete set null,
  task_id     int references tasks(id) on delete set null,
  worked_on   date not null,
  minutes     int not null check (minutes > 0 and minutes <= 1440),
  note        text,
  billable    boolean not null default true,
  invoice_id  int,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists time_entries_user on time_entries (user_id, worked_on desc);
create index if not exists time_entries_client on time_entries (client_id, worked_on desc);
create index if not exists time_entries_task on time_entries (task_id);

-- A running timer, at most one per person. Stopping it turns it into a time entry.
create table if not exists time_timers (
  user_id     int primary key references users(id) on delete cascade,
  started_at  timestamptz not null default now(),
  client_id   int references clients(id) on delete set null,
  project_id  int references projects(id) on delete set null,
  task_id     int references tasks(id) on delete set null,
  note        text,
  billable    boolean not null default true
);

alter table time_entries  enable row level security;
alter table time_timers   enable row level security;

-- ---- Phase 2: invoices ----
-- Business details printed on invoices, and the invoice counter. Edited by admins in Hub (/team/settings).
create table if not exists settings (
  key    text primary key,
  value  text not null
);

-- Invoices are fixed-price line items. number is assigned when the invoice is created (INV-117, INV-118…).
-- Totals are stored so a sent invoice never changes if item rules change later.
create table if not exists invoices (
  id           serial primary key,
  number       text not null unique,
  client_id    int not null references clients(id) on delete restrict,
  status       text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  issued_on    date not null,
  due_on       date not null,
  terms        text not null default 'Due on Receipt',
  notes        text,
  conditions   text,
  subtotal     numeric(14, 2) not null default 0,
  total        numeric(14, 2) not null default 0,
  amount_paid  numeric(14, 2) not null default 0,
  currency     text not null default 'NGN',
  created_by   int references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  sent_at      timestamptz,
  paid_at      timestamptz,
  voided_at    timestamptz
);
create index if not exists invoices_client on invoices (client_id, issued_on desc);

create table if not exists invoice_items (
  id           serial primary key,
  invoice_id   int not null references invoices(id) on delete cascade,
  position     int not null,
  description  text not null,
  qty          numeric(10, 2) not null default 1,
  rate         numeric(14, 2) not null default 0,
  amount       numeric(14, 2) not null default 0
);
create index if not exists invoice_items_invoice on invoice_items (invoice_id, position);

create table if not exists invoice_payments (
  id           serial primary key,
  invoice_id   int not null references invoices(id) on delete cascade,
  amount       numeric(14, 2) not null check (amount > 0),
  paid_on      date not null,
  note         text,
  recorded_by  int references users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists invoice_payments_invoice on invoice_payments (invoice_id);

alter table settings          enable row level security;
alter table invoices          enable row level security;
alter table invoice_items     enable row level security;
alter table invoice_payments  enable row level security;

-- ---- Phase 3: file attachments on requests ----
-- Files live in storage (Supabase Storage in production, a local folder in development); this records them.
-- comment_id null = attached to the request itself. internal = attached to an internal note (team only).
create table if not exists request_attachments (
  id            serial primary key,
  request_id    int not null references requests(id) on delete cascade,
  comment_id    int references request_comments(id) on delete cascade,
  uploaded_by   int references users(id) on delete set null,
  filename      text not null,
  content_type  text not null,
  size_bytes    int not null,
  storage_path  text not null unique,
  internal      boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists request_attachments_request on request_attachments (request_id);
alter table request_attachments enable row level security;

-- ---- Phase 3: monthly client reports ----
-- A report's content is worked out from Hub's data for that month; this keeps the team's note and whether it
-- has been published to the client (only published reports appear in the client's portal).
create table if not exists client_reports (
  client_id     int not null references clients(id) on delete cascade,
  month         text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  note          text,
  published_at  timestamptz,
  published_by  int references users(id) on delete set null,
  emailed_at    timestamptz,                    -- the client is told once, even if it is unpublished and published again
  updated_at    timestamptz not null default now(),
  primary key (client_id, month)
);
alter table client_reports enable row level security;

-- ---- Phase 3: uptime monitoring ----
-- Sites Hub checks every few minutes (an external scheduler calls /api/cron/uptime). A site is "down" after two
-- failed checks in a row; each down spell is an outage, which is what uptime percentages are worked out from.
create table if not exists monitors (
  id                 serial primary key,
  client_id          int references clients(id) on delete cascade,          -- null: one of BeamX's own sites
  project_id         int references projects(id) on delete set null,
  name               text not null,
  url                text not null check (url ~* '^https?://'),
  keyword            text,                                                  -- must appear on the page, if set
  visible_to_client  boolean not null default true,
  paused_at          timestamptz,
  status             text not null default 'unknown' check (status in ('unknown', 'up', 'down')),
  fail_streak        int not null default 0,
  failing_since      timestamptz,                                           -- first failed check of the current streak
  last_checked_at    timestamptz,
  last_ms            int,
  last_error         text,
  ssl_expires_on     date,
  ssl_checked_at     timestamptz,
  ssl_alerted_for    date,                                                  -- the expiry date the team was warned about
  created_by         int references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists monitors_client on monitors (client_id);
alter table monitors enable row level security;

-- Recent individual checks (kept for 30 days) for the response-time strip on a site's page.
create table if not exists monitor_checks (
  id           bigserial primary key,
  monitor_id   int not null references monitors(id) on delete cascade,
  checked_at   timestamptz not null default now(),
  ok           boolean not null,
  ms           int,
  status_code  int,
  error        text
);
create index if not exists monitor_checks_recent on monitor_checks (monitor_id, checked_at desc);
create index if not exists monitor_checks_age on monitor_checks (checked_at);
alter table monitor_checks enable row level security;

-- Each time a site was down: kept for good, for uptime percentages and monthly reports.
create table if not exists monitor_outages (
  id          serial primary key,
  monitor_id  int not null references monitors(id) on delete cascade,
  started_at  timestamptz not null,
  ended_at    timestamptz,
  cause       text
);
create index if not exists monitor_outages_monitor on monitor_outages (monitor_id, started_at desc);
create unique index if not exists monitor_outages_open on monitor_outages (monitor_id) where ended_at is null;
alter table monitor_outages enable row level security;

-- ---- Phase 3: internal wiki ----
-- Staff-only pages (SOPs, how-tos, client setup notes) in simple Markdown. Every save is also kept in
-- wiki_revisions, so any earlier version can be viewed or restored.
create table if not exists wiki_pages (
  id          serial primary key,
  title       text not null,
  body        text not null default '',
  section     text,                                              -- e.g. "Deploys", "Onboarding"
  client_id   int references clients(id) on delete set null,     -- notes about one client's setup
  pinned      boolean not null default false,
  version     int not null default 1,                            -- bumped on every save, to catch clashing edits
  created_by  int references users(id) on delete set null,
  updated_by  int references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists wiki_pages_title on wiki_pages (lower(title));
create index if not exists wiki_pages_client on wiki_pages (client_id);
alter table wiki_pages enable row level security;

create table if not exists wiki_revisions (
  id          serial primary key,
  page_id     int not null references wiki_pages(id) on delete cascade,
  title       text not null,
  body        text not null,
  edited_by   int references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists wiki_revisions_page on wiki_revisions (page_id, created_at desc);
alter table wiki_revisions enable row level security;

-- ---- Hardening: sign-in throttling ----
-- One row per failed sign-in (or reset request), keyed by e.g. "email:ada@x.com" or "ip:1.2.3.4". Rows older than a
-- day are deleted as new ones arrive. Counted in the database because Vercel runs many separate server instances.
create table if not exists auth_attempts (
  id          bigserial primary key,
  key         text not null,
  created_at  timestamptz not null default now()
);
create index if not exists auth_attempts_key on auth_attempts (key, created_at desc);
create index if not exists auth_attempts_age on auth_attempts (created_at);
alter table auth_attempts enable row level security;

-- ---- Hardening: error tracking ----
-- Server errors (from instrumentation.ts) and browser errors (from /api/errors), grouped by a fingerprint of the
-- error and the route, so a recurring error is one row with a count. Admins see them on /team/errors.
create table if not exists app_errors (
  id           serial primary key,
  fingerprint  text not null unique,
  source       text not null check (source in ('server', 'browser')),
  name         text,
  message      text not null,
  route        text,
  method       text,
  digest       text,
  stack        text,
  count        int not null default 1,
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  emailed_at   timestamptz,
  resolved_at  timestamptz
);
create index if not exists app_errors_recent on app_errors (last_seen desc);
alter table app_errors enable row level security;

-- ---- Recurring tasks ----
-- A schedule creates a task on the board ahead of each due date (lead_days before it), then moves next_due on.
-- If runs were missed, only one task is created for the latest due date. anchor_day keeps "monthly on the 31st"
-- on the last day of shorter months without drifting.
create table if not exists task_schedules (
  id              serial primary key,
  title           text not null,
  description     text not null default '',
  priority        text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_id     int references users(id) on delete set null,
  client_id       int references clients(id) on delete cascade,
  show_to_client  boolean not null default true,
  frequency       text not null check (frequency in ('weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly')),
  anchor_day      int not null check (anchor_day between 1 and 31),
  next_due        date not null,
  lead_days       int not null default 3 check (lead_days between 0 and 60),
  paused_at       timestamptz,
  last_created_on date,
  created_by      int references users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists task_schedules_due on task_schedules (next_due) where paused_at is null;
alter table task_schedules enable row level security;
alter table tasks add column if not exists schedule_id int references task_schedules(id) on delete set null;
create unique index if not exists tasks_schedule_due on tasks (schedule_id, due_on) where schedule_id is not null;

-- ---- Maintenance plans (recurring invoices) ----
-- A plan bills a client the same items every month, quarter or year. On next_issue the daily job creates the
-- invoice (a draft for the team to check, or sent straight away if auto_send), then moves next_issue on.
-- includes is shown to the client in their portal ("what your plan covers").
create table if not exists invoice_plans (
  id                 serial primary key,
  client_id          int not null references clients(id) on delete cascade,
  name               text not null,                      -- e.g. "Website care plan"
  includes           text,                               -- what it covers, shown to the client
  frequency          text not null check (frequency in ('monthly', 'quarterly', 'yearly')),
  anchor_day         int not null check (anchor_day between 1 and 31),
  next_issue         date not null,
  due_days           int not null default 0 check (due_days between 0 and 90),
  auto_send          boolean not null default false,
  visible_to_client  boolean not null default true,
  notes              text,                               -- invoice notes; empty uses the Settings default
  paused_at          timestamptz,
  created_by         int references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists invoice_plans_client on invoice_plans (client_id);
alter table invoice_plans enable row level security;

create table if not exists invoice_plan_items (
  id           serial primary key,
  plan_id      int not null references invoice_plans(id) on delete cascade,
  position     int not null,
  description  text not null,                            -- "{period}" becomes e.g. "December 2026"
  qty          numeric(10, 2) not null default 1,
  rate         numeric(14, 2) not null default 0
);
create index if not exists invoice_plan_items_plan on invoice_plan_items (plan_id, position);
alter table invoice_plan_items enable row level security;

alter table invoices add column if not exists plan_id int references invoice_plans(id) on delete set null;
alter table invoices add column if not exists plan_period date;
create unique index if not exists invoices_plan_period on invoices (plan_id, plan_period) where plan_id is not null;

-- ---- Clients reply by email (lib/replies.ts) ----
-- Request emails to clients carry a personal Reply-To address (reply+<request>-<user>-<signature>@INBOUND_EMAIL_DOMAIN).
-- Resend receives the reply and calls /api/inbound-email, which adds it to the request's conversation.
alter table request_comments add column if not exists via_email boolean not null default false;

-- Every email that arrived, and what Hub did with it. provider_id (Resend's id) stops a retried webhook adding a
-- reply twice. Shown to admins in Admin → Settings.
create table if not exists inbound_emails (
  id            serial primary key,
  provider_id   text not null unique,
  from_address  text,
  subject       text,
  request_id    int references requests(id) on delete set null,
  user_id       int references users(id) on delete set null,
  comment_id    int references request_comments(id) on delete set null,
  status        text not null default 'processing' check (status in ('processing', 'added', 'ignored', 'rejected', 'failed')),
  reason        text,
  received_at   timestamptz not null default now()
);
create index if not exists inbound_emails_recent on inbound_emails (received_at desc);
alter table inbound_emails enable row level security;

-- ---- Status pages ----
-- A client's public status page lives at /status/<status_token>. Null means it is off (the default); a new token
-- makes the old link stop working.
alter table clients add column if not exists status_token text;
create unique index if not exists clients_status_token on clients (status_token) where status_token is not null;

-- ---- Client logos ----
-- Storage path of the client's logo (PNG, JPG or WebP) in the private hub-attachments bucket, served by /logos/<id>
-- to staff and to that client's own users. Null = no logo; the UI shows the client's initials instead.
alter table clients add column if not exists logo_path text;

-- ---- Weekly reports ----
-- Each team member writes one report a week (Markdown), dated the Monday it is written. Claude can read a report
-- and suggest actions (new tasks, tasks to mark done, work to log); nothing changes until a person applies one.
create table if not exists weekly_reports (
  id            serial primary key,
  user_id       int not null references users(id) on delete cascade,
  week_of       date not null,                  -- the Monday the report is dated
  body          text not null default '',
  suggested_at  timestamptz,                    -- when Claude last read it
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, week_of)
);
create index if not exists weekly_reports_week on weekly_reports (week_of desc);

create table if not exists report_suggestions (
  id              serial primary key,
  report_id       int not null references weekly_reports(id) on delete cascade,
  kind            text not null check (kind in ('create_task', 'complete_task', 'log_work')),
  title           text not null,                -- the task title, or the work log line
  detail          text,                         -- task description
  reason          text,                         -- the line in the report it came from
  client_id       int references clients(id) on delete set null,
  task_id         int references tasks(id) on delete set null,     -- complete_task: the task to finish
  assignee_id     int references users(id) on delete set null,
  due_on          date,
  priority        text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status          text not null default 'pending' check (status in ('pending', 'applied', 'dismissed')),
  result_task_id  int references tasks(id) on delete set null,     -- create_task: the task it made
  decided_by      int references users(id) on delete set null,
  decided_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists report_suggestions_report on report_suggestions (report_id, id);
-- A small WebP copy of the logo (112 px, a few KB) as a data: URL, put straight into pages so logos show with the
-- page instead of loading one by one. Made on upload; for older logos, the first time /logos/<id> serves them.
alter table clients add column if not exists logo_thumb text;

-- ---- Calendar events ----
-- Things on the team calendar that are not tasks: meetings, calls, client visits, days off. Optional times are
-- Lagos local time; no start time = all day.
create table if not exists calendar_events (
  id          serial primary key,
  title       text not null,
  day         date not null,
  start_time  time,
  end_time    time,
  client_id   int references clients(id) on delete set null,
  location    text,                           -- a place or a meeting link
  notes       text,
  created_by  int references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists calendar_events_day on calendar_events (day);

-- A private calendar feed per team member (/api/calendar/<token>), for subscribing in Zoho, Google or Outlook.
-- Only a SHA-256 hash of the token is kept; the link is shown once when made. Null = no feed.
alter table users add column if not exists calendar_token_hash text;
create unique index if not exists users_calendar_token on users (calendar_token_hash) where calendar_token_hash is not null;

-- ---- Vault access ----
-- Admins see every login. Other staff see a login when it is shared with everyone on the team (the default, and
-- what every login made before this was), or when an admin has ticked them in credential_access.
alter table credentials add column if not exists everyone boolean not null default true;
create table if not exists credential_access (
  credential_id  int not null references credentials(id) on delete cascade,
  user_id        int not null references users(id) on delete cascade,
  granted_by     int references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (credential_id, user_id)
);
create index if not exists credential_access_user on credential_access (user_id);
alter table credential_access enable row level security;
-- Changing who can see a login is written to the access log too.
alter table credential_events drop constraint if exists credential_events_action_check;
alter table credential_events add constraint credential_events_action_check
  check (action in ('reveal_password', 'reveal_notes', 'view_code', 'created', 'updated', 'archived', 'restored', 'deleted', 'access_changed'));

-- ---- Project plans ----
-- A project's plan is an ordered list of milestones (Discovery, Design, Build, Launch...). Tasks can belong to a
-- project and to one of its milestones. A milestone is done only when someone marks it (completed_at); Hub works out
-- "in progress" from its tasks. show_to_client: whether the client's portal timeline lists it.
create table if not exists milestones (
  id              serial primary key,
  project_id      int not null references projects(id) on delete cascade,
  position        int not null default 0,
  name            text not null,
  description     text not null default '',
  due_on          date,
  show_to_client  boolean not null default true,
  completed_at    timestamptz,
  completed_by    int references users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists milestones_project on milestones (project_id, position);
alter table milestones enable row level security;
alter table tasks add column if not exists project_id int references projects(id) on delete set null;
alter table tasks add column if not exists milestone_id int references milestones(id) on delete set null;
create index if not exists tasks_project on tasks (project_id) where project_id is not null;
create index if not exists tasks_milestone on tasks (milestone_id) where milestone_id is not null;

-- Plan templates ("Website build", "Monthly maintenance"): a plan saved from a project, to start other projects from.
-- offset_days: the target date as days after the start date chosen when the template is used (null = no date).
-- Template tasks are titles only; using the template adds them to the backlog, unassigned.
create table if not exists plan_templates (
  id          serial primary key,
  name        text not null,
  created_by  int references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists plan_template_milestones (
  id           serial primary key,
  template_id  int not null references plan_templates(id) on delete cascade,
  position     int not null default 0,
  name         text not null,
  description  text not null default '',
  offset_days  int
);
create index if not exists plan_template_milestones_template on plan_template_milestones (template_id, position);
create table if not exists plan_template_tasks (
  id                     serial primary key,
  template_milestone_id  int not null references plan_template_milestones(id) on delete cascade,
  position               int not null default 0,
  title                  text not null
);
create index if not exists plan_template_tasks_milestone on plan_template_tasks (template_milestone_id, position);
alter table plan_templates enable row level security;
alter table plan_template_milestones enable row level security;
alter table plan_template_tasks enable row level security;

-- Templates remember whether each milestone is shown to the client (team-only steps such as internal QA stay hidden).
alter table plan_template_milestones add column if not exists show_to_client boolean not null default true;

-- Weekly reports and project plans: suggestions can mark a milestone done (complete_milestone, milestone_id), and a
-- new task can be suggested under a project and milestone. assignee_reason says why that person was suggested.
alter table report_suggestions drop constraint if exists report_suggestions_kind_check;
alter table report_suggestions add constraint report_suggestions_kind_check
  check (kind in ('create_task', 'complete_task', 'log_work', 'complete_milestone'));
alter table report_suggestions add column if not exists project_id int references projects(id) on delete set null;
alter table report_suggestions add column if not exists milestone_id int references milestones(id) on delete set null;
alter table report_suggestions add column if not exists assignee_reason text;

-- ---- Other calendars in Hub ----
-- Each team member can add the private iCal link of their own Google, Zoho or Outlook calendar. Hub reads it every
-- 15 minutes or so (lib/calendar-sync.ts) and keeps the next few months in calendar_busy, one row per event per
-- Lagos day. The owner sees titles and places; everyone else only sees that they are busy, and only for events
-- marked busy (busy = false for "free"/transparent ones). The link is a secret, so it is kept encrypted.
create table if not exists calendar_sources (
  id           serial primary key,
  user_id      int not null references users(id) on delete cascade,
  url_enc      text not null,                  -- encrypted with ENCRYPTION_KEY (lib/crypto.ts)
  host         text not null,                  -- shown on the page, e.g. calendar.google.com
  added_at     timestamptz not null default now(),
  checked_at   timestamptz,                    -- last attempt
  synced_at    timestamptz,                    -- last success
  error        text,                           -- why the last attempt failed, null when it worked
  event_count  int not null default 0
);
create table if not exists calendar_busy (
  id          bigserial primary key,
  user_id     int not null references users(id) on delete cascade,
  day         date not null,
  start_time  time,                            -- null = all day
  end_time    time,                            -- 24:00 when it runs past midnight
  title       text not null default '',
  location    text,
  busy        boolean not null default true
);
create index if not exists calendar_busy_day on calendar_busy (day, user_id);
create index if not exists calendar_busy_user on calendar_busy (user_id);
alter table calendar_sources enable row level security;
alter table calendar_busy enable row level security;

-- Several calendars per person (e.g. Google and Zoho), up to 5. calendar_sources was first keyed by user_id; this
-- gives it its own id (existing links keep theirs), a name, and ties each calendar_busy row to its calendar.
alter table calendar_sources add column if not exists id serial;
alter table calendar_sources add column if not exists name text not null default '';
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'calendar_sources'::regclass and contype = 'p'
             and pg_get_constraintdef(oid) = 'PRIMARY KEY (user_id)') then
    alter table calendar_sources drop constraint calendar_sources_pkey;
    alter table calendar_sources add primary key (id);
  end if;
end $$;
create index if not exists calendar_sources_user on calendar_sources (user_id);
alter table calendar_busy add column if not exists source_id int references calendar_sources(id) on delete cascade;
update calendar_busy b set source_id = s.id from calendar_sources s where b.source_id is null and s.user_id = b.user_id;
create index if not exists calendar_busy_source on calendar_busy (source_id);

-- ---- People on calendar events ----
-- Who is in an event. An event with nobody is for the whole team (e.g. "Office closed"): it shows in everyone's
-- "My calendar" and private feed. With people, only theirs (the team calendar still shows every event).
create table if not exists calendar_event_people (
  event_id  int not null references calendar_events(id) on delete cascade,
  user_id   int not null references users(id) on delete cascade,
  primary key (event_id, user_id)
);
create index if not exists calendar_event_people_user on calendar_event_people (user_id);
alter table calendar_event_people enable row level security;

-- ---- Images in weekly reports and wiki pages ----
-- Uploaded from the document editor and written into the Markdown as ![alt](/files/doc/<key>). The key is random,
-- so one can't be guessed from another; /files/doc/<key> serves it to signed-in staff only. Images are kept when a
-- page or report changes, since wiki revisions may still show them.
create table if not exists doc_images (
  id            serial primary key,
  key           text not null unique,
  storage_path  text not null,
  content_type  text not null,
  size_bytes    int not null,
  uploaded_by   int references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
alter table doc_images enable row level security;

-- ---- One-off invoices ----
-- An invoice for someone who isn't a client in Hub: no client_id, and the name (required), email and postal address
-- are typed on the invoice itself. Clients never see these (the portal only shows its own client's invoices).
alter table invoices alter column client_id drop not null;
alter table invoices add column if not exists bill_name    text;
alter table invoices add column if not exists bill_email   text;
alter table invoices add column if not exists bill_address text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'invoices_bill_to') then
    alter table invoices add constraint invoices_bill_to check (client_id is not null or nullif(trim(bill_name), '') is not null);
  end if;
end $$;

-- ---- Clients sent from BeamX Lens ----
-- Lens (the AI adviser app) sends won leads to /api/lens/clients. lens_user_id is the Lens account id, so a
-- second send links to the same client instead of making another. Null for clients added in Hub.
alter table clients add column if not exists lens_user_id text;
create unique index if not exists clients_lens_user on clients (lens_user_id) where lens_user_id is not null;

-- ---- BeamX's own projects ----
-- A project with no client is one of BeamX's own (the website, Hub itself). Its tasks are internal, its milestones
-- are never shown in a portal, and its activity is team-only. Only admins add projects (app/team/clients/actions.ts).
alter table projects alter column client_id drop not null;
