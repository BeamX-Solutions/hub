import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { db } from './db';

// Calendar events that are not tasks (meetings, calls, visits, days off), who is in them, and each team member's
// private calendar feed. An event with nobody in it is for the whole team. Not server actions: callers check the
// session first.

export type CalendarEntry = {
  id: number; title: string; day: string; start_time: string | null; end_time: string | null;
  client_id: number | null; client_name: string | null; location: string | null; notes: string | null;
  created_by: number | null; creator_name: string | null; updated_at: Date;
  people_ids: number[]; people_names: string[]; // empty = the whole team
};

export type EventInput = {
  title: string; day: string; startTime: string | null; endTime: string | null; clientId: number | null;
  location: string | null; notes: string | null; peopleIds: number[];
};

const columns = (sql: ReturnType<typeof db>) => sql`
  e.id, e.title, e.day::text as day, to_char(e.start_time, 'HH24:MI') as start_time, to_char(e.end_time, 'HH24:MI') as end_time,
  e.client_id, c.name as client_name, e.location, e.notes, e.created_by, u.name as creator_name, e.updated_at,
  array(select p.user_id from calendar_event_people p join users pu on pu.id = p.user_id where p.event_id = e.id order by pu.name) as people_ids,
  array(select pu.name from calendar_event_people p join users pu on pu.id = p.user_id where p.event_id = e.id order by pu.name) as people_names`;

export async function listEvents(from: string, to: string): Promise<CalendarEntry[]> {
  const sql = db();
  return sql<CalendarEntry[]>`select ${columns(sql)} from calendar_events e
    left join clients c on c.id = e.client_id left join users u on u.id = e.created_by
    where e.day between ${from} and ${to} order by e.day, e.start_time nulls first, e.title`;
}

export async function getEvent(id: number): Promise<CalendarEntry | null> {
  const sql = db();
  const [row] = await sql<CalendarEntry[]>`select ${columns(sql)} from calendar_events e
    left join clients c on c.id = e.client_id left join users u on u.id = e.created_by where e.id = ${id}`;
  return row ?? null;
}

type Sql = ReturnType<typeof db>;
async function setPeople(tx: Sql, eventId: number, userIds: number[]) {
  const ids = [...new Set(userIds)];
  await tx`delete from calendar_event_people where event_id = ${eventId} ${ids.length ? tx`and user_id <> all(${ids}::int[])` : tx``}`;
  for (const u of ids) await tx`insert into calendar_event_people (event_id, user_id) values (${eventId}, ${u}) on conflict do nothing`;
}

export async function createEvent(e: EventInput, userId: number): Promise<number> {
  return db().begin(async (tx) => {
    const [row] = await tx<{ id: number }[]>`
      insert into calendar_events (title, day, start_time, end_time, client_id, location, notes, created_by)
      values (${e.title}, ${e.day}, ${e.startTime}, ${e.endTime}, ${e.clientId}, ${e.location}, ${e.notes}, ${userId}) returning id`;
    await setPeople(tx as unknown as Sql, row.id, e.peopleIds);
    return row.id;
  });
}

export async function updateEvent(id: number, e: EventInput): Promise<boolean> {
  return db().begin(async (tx) => {
    const rows = await tx`update calendar_events set title = ${e.title}, day = ${e.day}, start_time = ${e.startTime},
      end_time = ${e.endTime}, client_id = ${e.clientId}, location = ${e.location}, notes = ${e.notes}, updated_at = now()
      where id = ${id} returning id`;
    if (rows.length) await setPeople(tx as unknown as Sql, id, e.peopleIds);
    return rows.length > 0;
  });
}

export async function deleteEvent(id: number): Promise<boolean> {
  return (await db()`delete from calendar_events where id = ${id} returning id`).length > 0;
}

/** "10:00–11:00", "10:00", or "All day". */
export const eventTime = (e: Pick<CalendarEntry, 'start_time' | 'end_time'>) =>
  !e.start_time ? 'All day' : e.end_time ? `${e.start_time}–${e.end_time}` : e.start_time;

// ---- clashes

export type Clash = { userId: number; name: string; what: string };

const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** A timed stretch in minutes; no end = an hour (as in the feed), no start = the whole day. */
const span = (start: string | null, end: string | null): [number, number] =>
  !start ? [0, 1440] : [mins(start), end ? mins(end) : Math.min(mins(start) + 60, 1440)];
const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1] || a[0] === b[0];

/**
 * People in a timed event who are busy then: in their own calendar (busy times only, never titles, even for the
 * person themselves, since this page is seen by the whole team) or in another Hub event they're in.
 */
export async function eventClashes(e: Pick<CalendarEntry, 'id' | 'day' | 'start_time' | 'end_time' | 'people_ids' | 'people_names'>): Promise<Clash[]> {
  if (!e.start_time || !e.people_ids.length) return [];
  const sql = db();
  const mine = span(e.start_time, e.end_time);
  const names = new Map(e.people_ids.map((id, i) => [id, e.people_names[i]]));
  const [busy, others] = await Promise.all([
    sql<{ user_id: number; s: string | null; e: string | null }[]>`
      select b.user_id, to_char(b.start_time, 'HH24:MI') as s, to_char(b.end_time, 'HH24:MI') as e from calendar_busy b
      where b.user_id = any(${e.people_ids}::int[]) and b.day = ${e.day} and b.busy order by b.start_time nulls first`,
    sql<{ user_id: number; title: string; s: string | null; e: string | null }[]>`
      select p.user_id, x.title, to_char(x.start_time, 'HH24:MI') as s, to_char(x.end_time, 'HH24:MI') as e
      from calendar_events x join calendar_event_people p on p.event_id = x.id
      where p.user_id = any(${e.people_ids}::int[]) and x.day = ${e.day} and x.id <> ${e.id} order by x.start_time nulls first`,
  ]);
  const out: Clash[] = [];
  for (const b of busy) {
    if (!overlaps(mine, span(b.s, b.e))) continue;
    out.push({ userId: b.user_id, name: names.get(b.user_id) ?? '', what: b.s ? `busy ${b.e && b.e !== b.s ? `${b.s}–${b.e}` : b.s} in their own calendar` : 'busy all day in their own calendar' });
  }
  for (const o of others) {
    if (!overlaps(mine, span(o.s, o.e))) continue;
    out.push({ userId: o.user_id, name: names.get(o.user_id) ?? '', what: `also in "${o.title}" (${eventTime({ start_time: o.s, end_time: o.e })})` });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---- private calendar feeds

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function hasCalendarFeed(userId: number): Promise<boolean> {
  const [row] = await db()`select calendar_token_hash is not null as on from users where id = ${userId}`;
  return !!row?.on;
}

/** Makes a new feed token for the person (the old link stops working) and returns it. Only its hash is stored. */
export async function newCalendarFeed(userId: number): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  await db()`update users set calendar_token_hash = ${hash(token)} where id = ${userId}`;
  return token;
}

export async function stopCalendarFeed(userId: number) {
  await db()`update users set calendar_token_hash = null where id = ${userId}`;
}

/** The active team member a feed token belongs to, or null. */
export async function feedOwner(token: string): Promise<{ id: number; name: string } | null> {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const [row] = await db()<{ id: number; name: string }[]>`select id, name from users
    where calendar_token_hash = ${hash(token)} and kind = 'staff' and active and password_hash is not null`;
  return row ?? null;
}
