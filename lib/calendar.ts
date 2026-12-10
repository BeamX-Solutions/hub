import 'server-only';
import { db } from './db';

// The team calendar: dated things from the rest of Hub, gathered for one month.
// Not a server action; the calendar page checks the session first.

export type CalendarKind = 'event' | 'task' | 'renewal' | 'invoice';

export type CalendarEvent = {
  kind: CalendarKind;
  id: number;
  day: string;            // YYYY-MM-DD
  title: string;
  client_name: string | null;
  detail: string | null;  // assignee, renewal type, invoice number…
  status: string;         // task status, 'tracked', invoice status
  late: boolean;          // past its date and not finished
  start_time: string | null; // events only: HH:MM (Lagos), null = all day
  end_time: string | null;
};

export async function calendarEvents(from: string, to: string, f: { kinds: CalendarKind[]; userId?: number | null }): Promise<CalendarEvent[]> {
  const sql = db();
  const today = sql`(now() at time zone 'Africa/Lagos')::date`;
  const parts: Promise<CalendarEvent[]>[] = [];
  if (f.kinds.includes('event')) {
    parts.push(sql<CalendarEvent[]>`
      select 'event' as kind, e.id, e.day::text as day, e.title, c.name as client_name, e.location as detail,
             'event' as status, false as late, to_char(e.start_time, 'HH24:MI') as start_time, to_char(e.end_time, 'HH24:MI') as end_time
      from calendar_events e left join clients c on c.id = e.client_id
      where e.day between ${from} and ${to}`);
  }
  if (f.kinds.includes('task')) {
    parts.push(sql<CalendarEvent[]>`
      select 'task' as kind, t.id, t.due_on::text as day, t.title, c.name as client_name, (select string_agg(u.name, ', ' order by u.id <> t.assignee_id, u.name) from task_assignees ta join users u on u.id = ta.user_id where ta.task_id = t.id) as detail,
             t.status, (t.status <> 'done' and t.due_on < ${today}) as late, null as start_time, null as end_time
      from tasks t left join clients c on c.id = t.client_id
      where t.due_on between ${from} and ${to} ${f.userId ? sql`and exists (select 1 from task_assignees ta where ta.task_id = t.id and ta.user_id = ${f.userId})` : sql``}`);
  }
  if (f.kinds.includes('renewal')) {
    parts.push(sql<CalendarEvent[]>`
      select 'renewal' as kind, r.id, r.expires_on::text as day, r.name as title, c.name as client_name, r.kind as detail,
             'tracked' as status, (r.expires_on < ${today}) as late, null as start_time, null as end_time
      from renewals r left join clients c on c.id = r.client_id
      where r.stopped_at is null and r.expires_on between ${from} and ${to}`);
  }
  if (f.kinds.includes('invoice')) {
    parts.push(sql<CalendarEvent[]>`
      select 'invoice' as kind, i.id, i.due_on::text as day, i.number as title, c.name as client_name,
             (i.currency || ' ' || to_char(i.total - i.amount_paid, 'FM999,999,999,990.00')) as detail,
             i.status, (i.due_on < ${today}) as late, null as start_time, null as end_time
      from invoices i join clients c on c.id = i.client_id
      where i.status = 'sent' and i.total > i.amount_paid and i.due_on between ${from} and ${to}`);
  }
  const all = (await Promise.all(parts)).flat();
  const rank: Record<CalendarKind, number> = { event: 0, invoice: 1, renewal: 2, task: 3 };
  return all.sort((a, b) => a.day.localeCompare(b.day) || rank[a.kind] - rank[b.kind]
    || (a.start_time ?? '').localeCompare(b.start_time ?? '') || a.title.localeCompare(b.title));
}
