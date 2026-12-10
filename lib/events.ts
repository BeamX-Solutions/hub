import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { db } from './db';

// Calendar events that are not tasks (meetings, calls, visits, days off), and each team member's private calendar
// feed. Not server actions: callers check the session first.

export type CalendarEntry = {
  id: number; title: string; day: string; start_time: string | null; end_time: string | null;
  client_id: number | null; client_name: string | null; location: string | null; notes: string | null;
  created_by: number | null; creator_name: string | null; updated_at: Date;
};

export type EventInput = {
  title: string; day: string; startTime: string | null; endTime: string | null; clientId: number | null;
  location: string | null; notes: string | null;
};

const columns = (sql: ReturnType<typeof db>) => sql`
  e.id, e.title, e.day::text as day, to_char(e.start_time, 'HH24:MI') as start_time, to_char(e.end_time, 'HH24:MI') as end_time,
  e.client_id, c.name as client_name, e.location, e.notes, e.created_by, u.name as creator_name, e.updated_at`;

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

export async function createEvent(e: EventInput, userId: number): Promise<number> {
  const [row] = await db()<{ id: number }[]>`
    insert into calendar_events (title, day, start_time, end_time, client_id, location, notes, created_by)
    values (${e.title}, ${e.day}, ${e.startTime}, ${e.endTime}, ${e.clientId}, ${e.location}, ${e.notes}, ${userId}) returning id`;
  return row.id;
}

export async function updateEvent(id: number, e: EventInput): Promise<boolean> {
  const rows = await db()`update calendar_events set title = ${e.title}, day = ${e.day}, start_time = ${e.startTime},
    end_time = ${e.endTime}, client_id = ${e.clientId}, location = ${e.location}, notes = ${e.notes}, updated_at = now()
    where id = ${id} returning id`;
  return rows.length > 0;
}

export async function deleteEvent(id: number): Promise<boolean> {
  return (await db()`delete from calendar_events where id = ${id} returning id`).length > 0;
}

/** "10:00–11:00", "10:00", or "All day". */
export const eventTime = (e: Pick<CalendarEntry, 'start_time' | 'end_time'>) =>
  !e.start_time ? 'All day' : e.end_time ? `${e.start_time}–${e.end_time}` : e.start_time;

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
