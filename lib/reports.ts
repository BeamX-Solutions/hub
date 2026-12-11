import 'server-only';
import type { Activity } from './activity';
import { db } from './db';
import { uptimeForMonth } from './uptime';

// Monthly client reports. The content is worked out from Hub's data for the month; client_reports holds the
// team's note and the published flag. Not server actions: callers check the session (and, for clients,
// that the report is theirs and published) first.

export const isMonth = (m: string | undefined): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export function monthBounds(month: string) {
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); // last day of the month
  return { from, to };
}
export const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
/** This month and last month, in Lagos. Reports are usually written for last month; future months have none. */
export const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).slice(0, 7);
export const lastMonth = () => shiftMonth(thisMonth(), -1);
export const isReportMonth = (m: string | undefined): m is string => isMonth(m) && m <= thisMonth();

export type ReportMeta = { note: string | null; published_at: Date | null; published_by_name: string | null; emailed_at: Date | null };

export type ReportData = {
  work: Activity[];
  opened: number;
  completed: { id: number; title: string; closed_at: Date }[];
  stillOpen: { id: number; title: string; status: string }[];
  renewals: { name: string; kind: string; expires_on: Date; auto_renew: boolean }[];
  invoices: { id: number; number: string; total: string; status: string; issued_on: Date }[];
  owed: number;
  minutes: number | null;
  uptime: Awaited<ReturnType<typeof uptimeForMonth>>;
};

export async function reportMeta(clientId: number, month: string): Promise<ReportMeta> {
  const [row] = await db()`
    select r.note, r.published_at, u.name as published_by_name, r.emailed_at
    from client_reports r left join users u on u.id = r.published_by
    where r.client_id = ${clientId} and r.month = ${month}`;
  return (row as ReportMeta) ?? { note: null, published_at: null, published_by_name: null, emailed_at: null };
}

/** Everything a client's report shows for one month. Only client-visible work is included. */
export async function reportData(clientId: number, month: string, withTime: boolean): Promise<ReportData> {
  const sql = db();
  const { from, to } = monthBounds(month);
  const day = (col: string) => sql.unsafe(`(${col} at time zone 'Africa/Lagos')::date`);
  const [work, [{ opened }], completed, stillOpen, renewals, invoices, [{ owed }], minutes, uptime] = await Promise.all([
    sql<Activity[]>`
      select a.*, c.name as client_name, u.name as actor_name, u.kind as actor_kind, rq.title as request_title
      from activity a left join clients c on c.id = a.client_id left join users u on u.id = a.actor_id
      left join requests rq on rq.id = a.request_id
      where a.client_id = ${clientId} and a.client_visible and a.kind in ('task_done', 'work_logged', 'renewed', 'milestone_done')
        and ${day('a.created_at')} between ${from} and ${to}
      order by a.created_at`,
    sql`select count(*)::int as opened from requests where client_id = ${clientId} and ${day('created_at')} between ${from} and ${to}`,
    sql<ReportData['completed']>`
      select id, title, closed_at from requests
      where client_id = ${clientId} and status = 'done' and ${day('closed_at')} between ${from} and ${to} order by closed_at`,
    sql<ReportData['stillOpen']>`
      select id, title, status from requests
      where client_id = ${clientId} and status in ('new', 'accepted', 'in_progress', 'awaiting_client') and ${day('created_at')} <= ${to}
      order by created_at`,
    sql<ReportData['renewals']>`
      select name, kind, expires_on, auto_renew from renewals
      where client_id = ${clientId} and visible_to_client and stopped_at is null
        and expires_on between ${to}::date and ${to}::date + 60 order by expires_on`,
    sql<ReportData['invoices']>`
      select id, number, total, status, issued_on from invoices
      where client_id = ${clientId} and status in ('sent', 'paid') and issued_on between ${from} and ${to} order by issued_on`,
    sql`select coalesce(sum(total - amount_paid), 0)::float as owed from invoices where client_id = ${clientId} and status = 'sent'`,
    withTime
      ? sql`select coalesce(sum(minutes), 0)::int as n from time_entries where client_id = ${clientId} and worked_on between ${from} and ${to}`.then((r) => r[0].n as number)
      : Promise.resolve(null),
    uptimeForMonth(clientId, month),
  ]);
  return { work, opened, completed, stillOpen, renewals, invoices, owed, minutes, uptime };
}

export async function saveNote(clientId: number, month: string, note: string | null) {
  await db()`insert into client_reports (client_id, month, note) values (${clientId}, ${month}, ${note})
             on conflict (client_id, month) do update set note = excluded.note, updated_at = now()`;
}

export async function setPublished(clientId: number, month: string, userId: number | null) {
  await db()`insert into client_reports (client_id, month, published_at, published_by)
             values (${clientId}, ${month}, ${userId ? new Date() : null}, ${userId})
             on conflict (client_id, month) do update set published_at = excluded.published_at, published_by = excluded.published_by, updated_at = now()`;
}

/** Records that the client was emailed about this report (only ever done once). Returns true the first time. */
export async function markEmailed(clientId: number, month: string): Promise<boolean> {
  const rows = await db()`update client_reports set emailed_at = now() where client_id = ${clientId} and month = ${month} and emailed_at is null returning month`;
  return rows.length === 1;
}

/** Published months for one client, newest first (the client's Reports tab). */
export async function publishedMonths(clientId: number): Promise<{ month: string; published_at: Date }[]> {
  return db()`select month, published_at from client_reports where client_id = ${clientId} and published_at is not null order by month desc`;
}

export type OverviewRow = { client_id: number; client_name: string; work: number; completed: number; published_at: Date | null; has_note: boolean };

/** Every active client for one month, with a rough size of their report and whether it's published. */
export async function reportsOverview(month: string): Promise<OverviewRow[]> {
  const sql = db();
  const { from, to } = monthBounds(month);
  return sql<OverviewRow[]>`
    select c.id as client_id, c.name as client_name,
      (select count(*)::int from activity a where a.client_id = c.id and a.client_visible and a.kind in ('task_done', 'work_logged', 'renewed', 'milestone_done')
         and (a.created_at at time zone 'Africa/Lagos')::date between ${from} and ${to}) as work,
      (select count(*)::int from requests q where q.client_id = c.id and q.status = 'done'
         and (q.closed_at at time zone 'Africa/Lagos')::date between ${from} and ${to}) as completed,
      r.published_at, (r.note is not null and r.note <> '') as has_note
    from clients c left join client_reports r on r.client_id = c.id and r.month = ${month}
    where c.status <> 'archived'
    order by lower(c.name)`;
}
