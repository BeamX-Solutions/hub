import 'server-only';
import { db } from './db';

// The team calendar: dated things from the rest of Hub, gathered for one month, plus what people's own calendars
// say (calendar_busy, lib/calendar-sync.ts). Not a server action; the calendar page checks the session first.

export type CalendarKind = 'event' | 'task' | 'renewal' | 'invoice' | 'outside';

export type CalendarEvent = {
  kind: CalendarKind;
  id: number;
  day: string;            // YYYY-MM-DD
  title: string;
  client_name: string | null;
  detail: string | null;  // assignee, renewal type, invoice number, place…
  status: string;         // task status, 'tracked', invoice status
  late: boolean;          // past its date and not finished
  start_time: string | null; // events only: HH:MM (Lagos), null = all day
  end_time: string | null;
  people?: string | null;    // events only: who is in it, null = the whole team
};

/**
 * userId: only that person's tasks, the events they're in or that are for the whole team (nobody in them), and
 * with 'outside' only their own calendar.
 * viewerId: who is looking. Entries from their own calendar come with titles; other people's only as busy times,
 * one entry per person per day (or with busySpans, one per stretch of busy time, for the week grid), and the SQL
 * never reads anyone else's titles or places.
 */
export async function calendarEvents(from: string, to: string, f: { kinds: CalendarKind[]; userId?: number | null; viewerId?: number; busySpans?: boolean }): Promise<CalendarEvent[]> {
  const sql = db();
  const today = sql`(now() at time zone 'Africa/Lagos')::date`;
  const parts: Promise<CalendarEvent[]>[] = [];
  if (f.kinds.includes('event')) {
    parts.push(sql<CalendarEvent[]>`
      select 'event' as kind, e.id, e.day::text as day, e.title, c.name as client_name, e.location as detail,
             'event' as status, false as late, to_char(e.start_time, 'HH24:MI') as start_time, to_char(e.end_time, 'HH24:MI') as end_time,
             (select string_agg(u.name, ', ' order by u.name) from calendar_event_people p join users u on u.id = p.user_id where p.event_id = e.id) as people
      from calendar_events e left join clients c on c.id = e.client_id
      where e.day between ${from} and ${to} ${f.userId ? sql`and (exists (select 1 from calendar_event_people p where p.event_id = e.id and p.user_id = ${f.userId})
        or not exists (select 1 from calendar_event_people p where p.event_id = e.id))` : sql``}`);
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
  if (f.kinds.includes('outside') && f.viewerId) {
    parts.push(sql<CalendarEvent[]>`
      select 'outside' as kind, b.id::int as id, b.day::text as day, coalesce(nullif(b.title, ''), 'Busy') as title,
             coalesce(nullif(s.name, ''), s.host) as client_name, -- for 'outside': which of the person's calendars
             b.location as detail, 'mine' as status, false as late, to_char(b.start_time, 'HH24:MI') as start_time, to_char(b.end_time, 'HH24:MI') as end_time
      from calendar_busy b left join calendar_sources s on s.id = b.source_id
      where b.user_id = ${f.viewerId} and b.day between ${from} and ${to}`);
    if (!f.userId) parts.push(othersBusy(from, to, f.viewerId, !!f.busySpans));
  }
  const all = (await Promise.all(parts)).flat();
  const rank: Record<CalendarKind, number> = { event: 0, outside: 1, invoice: 2, renewal: 3, task: 4 };
  return all.sort((a, b) => a.day.localeCompare(b.day) || rank[a.kind] - rank[b.kind]
    || (a.start_time ?? '').localeCompare(b.start_time ?? '') || a.title.localeCompare(b.title));
}

/**
 * Other active team members' busy times, one entry per person per day, e.g. "10:00–12:00, 15:00", or with spans one
 * entry per stretch (all-day ones stay one entry with no start time). No titles.
 */
async function othersBusy(from: string, to: string, viewerId: number, spansWanted: boolean): Promise<CalendarEvent[]> {
  const rows = await db()<{ user_id: number; name: string; day: string; s: string | null; e: string | null }[]>`
    select b.user_id, u.name, b.day::text as day, to_char(b.start_time, 'HH24:MI') as s, to_char(b.end_time, 'HH24:MI') as e
    from calendar_busy b join users u on u.id = b.user_id
    where b.user_id <> ${viewerId} and b.busy and u.kind = 'staff' and u.active and b.day between ${from} and ${to}
    order by b.day, u.name, b.start_time nulls first`;
  type Row = (typeof rows)[number];
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(`${r.day}|${r.user_id}`, [...(groups.get(`${r.day}|${r.user_id}`) ?? []), r]);
  return [...groups.values()].flatMap((list) => {
    const { user_id, name, day } = list[0];
    const allDay = list.some((r) => !r.s);
    // Overlapping or touching times become one stretch.
    const spans: [string, string | null][] = [];
    for (const r of list) {
      if (!r.s) continue;
      const last = spans.at(-1);
      const end = r.e ?? r.s;
      if (last && r.s <= (last[1] ?? last[0])) { if (end > (last[1] ?? last[0])) last[1] = end; }
      else spans.push([r.s, r.e]);
    }
    const text = ([a, b]: [string, string | null]) => (b && b !== a ? `${a}–${b}` : a);
    const entry = (detail: string, start: string | null, end: string | null): CalendarEvent =>
      ({ kind: 'outside', id: user_id, day, title: name, client_name: null, detail, status: 'busy', late: false, start_time: start, end_time: end });
    if (allDay) return [entry('all day', null, null)];
    if (spansWanted) return spans.map((sp) => entry(text(sp), sp[0], sp[1]));
    return [entry(spans.map(text).join(', '), spans[0]?.[0] ?? null, null)];
  });
}
