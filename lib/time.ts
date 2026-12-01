import 'server-only';
import { db } from './db';

// Time tracking. Not server actions: callers check the session first (app/team/time/actions.ts and the pages).
// Durations are stored as whole minutes. Dates are calendar days in Lagos.

/**
 * Reads a duration as people type it: "1h 30m", "1h30", "1:30", "1.5" (hours), "1,5", "90m", "45 min", "2h".
 * A bare number means hours. Returns minutes, or null if it can't be read or is outside 1 minute to 24 hours.
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(',', '.').replace(/\s+/g, ' ');
  if (!s) return null;
  let minutes: number | null = null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2}):([0-5]\d)$/))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?$/))) minutes = Math.round(Number(m[1]) * 60);
  else if ((m = s.match(/^(\d+)\s*(?:m|min|mins|minute|minutes)$/))) minutes = Number(m[1]);
  else if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\s*(\d+)\s*(?:m|min|mins|minute|minutes)?$/))) {
    minutes = Math.round(Number(m[1]) * 60) + Number(m[2]);
  }
  return minutes != null && minutes >= 1 && minutes <= 1440 ? minutes : null;
}

/** 90 → "1h 30m", 45 → "45m", 120 → "2h", 0 → "0h". */
export function fmtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (!h && !m) return '0h';
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ');
}

export type TimeEntry = {
  id: number;
  user_id: number;
  user_name: string;
  client_id: number | null;
  client_name: string | null;
  project_id: number | null;
  project_name: string | null;
  task_id: number | null;
  task_title: string | null;
  worked_on: Date;
  minutes: number;
  note: string | null;
  billable: boolean;
  invoice_id: number | null;
  created_at: Date;
};

const select = (sql: ReturnType<typeof db>) => sql`
  select e.id, e.user_id, u.name as user_name, e.client_id, c.name as client_name, e.project_id, p.name as project_name,
         e.task_id, t.title as task_title, e.worked_on, e.minutes, e.note, e.billable, e.invoice_id, e.created_at
  from time_entries e
  join users u on u.id = e.user_id
  left join clients c on c.id = e.client_id
  left join projects p on p.id = e.project_id
  left join tasks t on t.id = e.task_id`;

export async function listEntries(f: {
  userId?: number | null; clientId?: number | null; internal?: boolean; taskId?: number; from?: string; to?: string; limit?: number;
}): Promise<TimeEntry[]> {
  const sql = db();
  return sql<TimeEntry[]>`${select(sql)}
    where true
      ${f.userId ? sql`and e.user_id = ${f.userId}` : sql``}
      ${f.clientId ? sql`and e.client_id = ${f.clientId}` : sql``}
      ${f.internal ? sql`and e.client_id is null` : sql``}
      ${f.taskId ? sql`and e.task_id = ${f.taskId}` : sql``}
      ${f.from ? sql`and e.worked_on >= ${f.from}` : sql``}
      ${f.to ? sql`and e.worked_on <= ${f.to}` : sql``}
    order by e.worked_on desc, e.created_at desc
    limit ${f.limit ?? 1000}`;
}

export async function getEntry(id: number): Promise<TimeEntry | null> {
  const sql = db();
  const [row] = await sql<TimeEntry[]>`${select(sql)} where e.id = ${id}`;
  return row ?? null;
}

export type EntryInput = {
  clientId: number | null; projectId: number | null; taskId: number | null;
  workedOn: string; minutes: number; note: string | null; billable: boolean;
};

export async function createEntry(userId: number, e: EntryInput): Promise<number> {
  const [row] = await db()`
    insert into time_entries (user_id, client_id, project_id, task_id, worked_on, minutes, note, billable)
    values (${userId}, ${e.clientId}, ${e.projectId}, ${e.taskId}, ${e.workedOn}, ${e.minutes}, ${e.note}, ${e.billable})
    returning id`;
  return row.id;
}

/** Refuses to change time that has been invoiced. */
export async function updateEntry(id: number, e: EntryInput): Promise<boolean> {
  const rows = await db()`
    update time_entries set client_id = ${e.clientId}, project_id = ${e.projectId}, task_id = ${e.taskId},
      worked_on = ${e.workedOn}, minutes = ${e.minutes}, note = ${e.note}, billable = ${e.billable}, updated_at = now()
    where id = ${id} and invoice_id is null returning id`;
  return rows.length === 1;
}

export async function deleteEntry(id: number): Promise<boolean> {
  const rows = await db()`delete from time_entries where id = ${id} and invoice_id is null returning id`;
  return rows.length === 1;
}

/** Total minutes logged on a task (all people). */
export async function taskMinutes(taskId: number): Promise<number> {
  const [{ n }] = await db()`select coalesce(sum(minutes), 0)::int as n from time_entries where task_id = ${taskId}`;
  return n;
}

/** A client's total and billable minutes for a date range (e.g. this month). */
export async function clientMinutes(clientId: number, from: string, to: string): Promise<{ total: number; billable: number }> {
  const [row] = await db()`
    select coalesce(sum(minutes), 0)::int as total, coalesce(sum(minutes) filter (where billable), 0)::int as billable
    from time_entries where client_id = ${clientId} and worked_on between ${from} and ${to}`;
  return { total: row.total, billable: row.billable };
}

// ---- Timer ----

export type Timer = {
  user_id: number; started_at: Date; client_id: number | null; client_name: string | null;
  project_id: number | null; task_id: number | null; task_title: string | null; note: string | null; billable: boolean;
};

export async function getTimer(userId: number): Promise<Timer | null> {
  const [row] = await db()<Timer[]>`
    select tm.*, c.name as client_name, t.title as task_title
    from time_timers tm left join clients c on c.id = tm.client_id left join tasks t on t.id = tm.task_id
    where tm.user_id = ${userId}`;
  return row ?? null;
}

/** Starts (or restarts) this person's timer. */
export async function startTimer(userId: number, t: Omit<EntryInput, 'workedOn' | 'minutes'>) {
  await db()`
    insert into time_timers (user_id, started_at, client_id, project_id, task_id, note, billable)
    values (${userId}, now(), ${t.clientId}, ${t.projectId}, ${t.taskId}, ${t.note}, ${t.billable})
    on conflict (user_id) do update set started_at = now(), client_id = excluded.client_id, project_id = excluded.project_id,
      task_id = excluded.task_id, note = excluded.note, billable = excluded.billable`;
}

/**
 * Stops the timer and saves the time as an entry dated the day it started (Lagos), rounded up to the minute.
 * Longer than 24 hours is capped (someone forgot it). Returns the minutes saved, or null if no timer was running.
 */
export async function stopTimer(userId: number): Promise<number | null> {
  const sql = db();
  const [t] = await sql`delete from time_timers where user_id = ${userId}
    returning client_id, project_id, task_id, note, billable,
      (started_at at time zone 'Africa/Lagos')::date::text as day,
      least(1440, greatest(1, ceil(extract(epoch from now() - started_at) / 60)))::int as minutes`;
  if (!t) return null;
  await createEntry(userId, {
    clientId: t.client_id, projectId: t.project_id, taskId: t.task_id, workedOn: t.day, minutes: t.minutes, note: t.note, billable: t.billable,
  });
  return t.minutes;
}

export async function discardTimer(userId: number) {
  await db()`delete from time_timers where user_id = ${userId}`;
}

// ---- Report ----

export type ReportRow = { key: number | null; name: string; minutes: number; billable: number };

/** Totals for a date range, grouped by client or by person. */
export async function report(by: 'client' | 'person', f: { from: string; to: string; clientId?: number | null; userId?: number | null }): Promise<ReportRow[]> {
  const sql = db();
  const where = sql`where e.worked_on between ${f.from} and ${f.to}
    ${f.clientId ? sql`and e.client_id = ${f.clientId}` : sql``}
    ${f.userId ? sql`and e.user_id = ${f.userId}` : sql``}`;
  return by === 'client'
    ? sql<ReportRow[]>`
        select e.client_id as key, coalesce(c.name, 'Internal (BeamX)') as name,
               sum(e.minutes)::int as minutes, coalesce(sum(e.minutes) filter (where e.billable), 0)::int as billable
        from time_entries e left join clients c on c.id = e.client_id ${where}
        group by e.client_id, c.name order by minutes desc`
    : sql<ReportRow[]>`
        select e.user_id as key, u.name as name,
               sum(e.minutes)::int as minutes, coalesce(sum(e.minutes) filter (where e.billable), 0)::int as billable
        from time_entries e join users u on u.id = e.user_id ${where}
        group by e.user_id, u.name order by minutes desc`;
}

/** Open tasks (and ones finished in the last 30 days) for the task picker. */
export async function taskOptions(): Promise<{ id: number; title: string; client_id: number | null; client_name: string | null }[]> {
  return db()`
    select t.id, t.title, t.client_id, c.name as client_name
    from tasks t left join clients c on c.id = t.client_id
    where t.status <> 'done' or t.completed_at > now() - interval '30 days'
    order by c.name nulls first, lower(t.title) limit 400`;
}

/** Monday (YYYY-MM-DD) of the week containing `day`. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
