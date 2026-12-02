import 'server-only';
import { logActivity } from './activity';
import { db } from './db';
import { sendMail } from './email';
import { daysFromNow, fmtDayYear } from './format';
import { staffEmails } from './notify';

// Renewals: domains, SSL, hosting and other things that expire. Not server actions: callers check the session first.
// days_left is worked out in the database against today's date in Lagos.

export const KINDS = ['domain', 'ssl', 'hosting', 'email', 'software', 'other'] as const;
export type Kind = (typeof KINDS)[number];
export const kindLabel: Record<Kind, string> = {
  domain: 'Domain',
  ssl: 'SSL certificate',
  hosting: 'Hosting',
  email: 'Email',
  software: 'Software licence',
  other: 'Other',
};

export type Renewal = {
  id: number;
  client_id: number | null;
  client_name: string | null;
  project_id: number | null;
  project_name: string | null;
  kind: Kind;
  name: string;
  provider: string | null;
  expires_on: Date;
  days_left: number;
  auto_renew: boolean;
  cost: string | null;
  currency: string;
  notes: string | null;
  visible_to_client: boolean;
  last_renewed_on: Date | null;
  stopped_at: Date | null;
};

const today = (sql: ReturnType<typeof db>) => sql`(now() at time zone 'Africa/Lagos')::date`;
const cols = (sql: ReturnType<typeof db>) => sql`
  r.id, r.client_id, cl.name as client_name, r.project_id, p.name as project_name, r.kind, r.name, r.provider,
  r.expires_on, (r.expires_on - ${today(sql)})::int as days_left, r.auto_renew, r.cost, r.currency, r.notes,
  r.visible_to_client, r.last_renewed_on, r.stopped_at`;
const from = (sql: ReturnType<typeof db>) => sql`
  renewals r left join clients cl on cl.id = r.client_id left join projects p on p.id = r.project_id`;

export async function listRenewals(f: {
  clientId?: number | null; internal?: boolean; kind?: Kind | null; stopped?: boolean; withinDays?: number; clientView?: boolean;
} = {}): Promise<Renewal[]> {
  const sql = db();
  return sql<Renewal[]>`
    select ${cols(sql)} from ${from(sql)}
    where (r.stopped_at is not null) = ${!!f.stopped}
      ${f.clientId ? sql`and r.client_id = ${f.clientId}` : sql``}
      ${f.internal ? sql`and r.client_id is null` : sql``}
      ${f.kind ? sql`and r.kind = ${f.kind}` : sql``}
      ${f.withinDays != null ? sql`and r.expires_on - ${today(sql)} <= ${f.withinDays}` : sql``}
      ${f.clientView ? sql`and r.visible_to_client` : sql``}
    order by r.expires_on, lower(r.name)`;
}

export async function getRenewal(id: number): Promise<Renewal | null> {
  const sql = db();
  const [row] = await sql<Renewal[]>`select ${cols(sql)} from ${from(sql)} where r.id = ${id}`;
  return row ?? null;
}

/** Tracked renewals that are overdue or due within `days`: the sidebar count. */
export async function countDueSoon(days = 14): Promise<number> {
  const sql = db();
  const [{ n }] = await sql`select count(*)::int as n from renewals where stopped_at is null and expires_on - ${today(sql)} <= ${days}`;
  return n;
}

export type RenewalInput = {
  clientId: number | null; projectId: number | null; kind: Kind; name: string; provider: string | null;
  expiresOn: string; autoRenew: boolean; cost: number | null; currency: string; notes: string | null; visibleToClient: boolean;
};

export async function createRenewal(r: RenewalInput, userId: number): Promise<number> {
  const [row] = await db()`
    insert into renewals (client_id, project_id, kind, name, provider, expires_on, auto_renew, cost, currency, notes, visible_to_client, created_by)
    values (${r.clientId}, ${r.projectId}, ${r.kind}, ${r.name}, ${r.provider}, ${r.expiresOn}, ${r.autoRenew}, ${r.cost},
            ${r.currency}, ${r.notes}, ${r.visibleToClient}, ${userId})
    returning id`;
  return row.id;
}

export async function updateRenewal(id: number, r: RenewalInput) {
  await db()`
    update renewals set client_id = ${r.clientId}, project_id = ${r.projectId}, kind = ${r.kind}, name = ${r.name},
      provider = ${r.provider}, expires_on = ${r.expiresOn}, auto_renew = ${r.autoRenew}, cost = ${r.cost},
      currency = ${r.currency}, notes = ${r.notes}, visible_to_client = ${r.visibleToClient}, updated_at = now()
    where id = ${id}`;
}

/** Moves the expiry date on after a renewal, and records it in the client's work log when they can see this item. */
export async function markRenewed(r: Renewal, newExpiry: string, userId: number) {
  const sql = db();
  await sql`update renewals set expires_on = ${newExpiry}, last_renewed_on = ${today(sql)}, updated_at = now() where id = ${r.id}`;
  await logActivity({
    clientId: r.client_id,
    actorId: userId,
    kind: 'renewed',
    summary: `Renewed ${kindLabel[r.kind].toLowerCase()} ${r.name} until ${fmtDayYear(newExpiry)}`,
    clientVisible: !!r.client_id && r.visible_to_client,
  });
}

export async function setStopped(id: number, stopped: boolean) {
  await db()`update renewals set stopped_at = ${stopped ? new Date() : null}, updated_at = now() where id = ${id}`;
}

export async function deleteRenewal(id: number) {
  await db()`delete from renewals where id = ${id}`;
}

export async function remindersSent(id: number): Promise<{ expires_on: Date; stage: number; sent_at: Date }[]> {
  return db()`select expires_on, stage, sent_at from renewal_reminders where renewal_id = ${id} order by sent_at desc limit 20`;
}

// ---- Daily reminders (app/api/cron/renewals) ----

export const STAGES = [30, 14, 7, 1] as const;

/**
 * On the 1st of each month (Lagos), tells the team last month's client reports are ready to review.
 * Sent once per month: the month is recorded in settings.
 */
export async function remindAboutReports(): Promise<boolean> {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  if (!today.endsWith('-01')) return false;
  const d = new Date(`${today}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1);
  const month = d.toISOString().slice(0, 7);
  const rows = await db()`insert into settings (key, value) values ('reports_reminded', ${month})
    on conflict (key) do update set value = excluded.value where settings.value <> excluded.value returning key`;
  if (!rows.length) return false;
  const label = d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  await sendMail({
    to: await staffEmails(),
    subject: `[BeamX Hub] ${label} client reports are ready to review`,
    heading: `${label} reports`,
    lines: ['Each client has a report for last month built from their work log, requests, renewals and invoices.', 'Add a short note to each and publish it, so clients see what you did for them.'],
    action: { label: 'Open reports', path: `/team/reports?month=${month}` },
  });
  return true;
}

/** The reminder stage for a number of days left: 30, 14, 7 or 1 day(s) before, 0 once expired, null if not due yet. */
export function stageFor(daysLeft: number): number | null {
  if (daysLeft < 0) return 0;
  for (const s of [...STAGES].reverse()) if (daysLeft <= s) return s; // smallest stage that covers it
  return null;
}

/**
 * Emails the team one digest of renewals that reached a new stage since the last run.
 * Each (renewal, expiry date, stage) is claimed in the database first, so a stage is never sent twice,
 * even if the job runs twice or misses a day.
 */
export async function sendDueReminders(): Promise<{ sent: number; items: string[] }> {
  const sql = db();
  const due = await listRenewals({ withinDays: 30 });
  const claimed: Renewal[] = [];
  for (const r of due) {
    const stage = stageFor(r.days_left);
    if (stage == null) continue;
    const rows = await sql`insert into renewal_reminders (renewal_id, expires_on, stage) values (${r.id}, ${r.expires_on}, ${stage})
                           on conflict do nothing returning renewal_id`;
    if (rows.length) claimed.push(r);
  }
  if (claimed.length === 0) return { sent: 0, items: [] };

  const line = (r: Renewal) =>
    `${r.name} · ${kindLabel[r.kind]} · ${r.client_name ?? 'BeamX'}: ${r.days_left < 0 ? 'expired' : 'expires'} ${fmtDayYear(r.expires_on)} (${daysFromNow(r.days_left)})` +
    `${r.auto_renew ? ', auto-renews' : ''}${r.provider ? `, ${r.provider}` : ''}`;
  const expired = claimed.filter((r) => r.days_left < 0);
  await sendMail({
    to: await staffEmails(),
    subject: expired.length
      ? `[BeamX Hub] ${expired.length} renewal${expired.length > 1 ? 's' : ''} expired, ${claimed.length - expired.length} due soon`
      : `[BeamX Hub] ${claimed.length} renewal${claimed.length > 1 ? 's' : ''} coming up`,
    heading: 'Renewals to look at',
    lines: [...claimed.map(line), 'Mark each one renewed in Hub once it\'s done, so the date moves on.'],
    action: { label: 'Open renewals', path: '/team/renewals' },
  });
  return { sent: claimed.length, items: claimed.map((r) => r.name) };
}
