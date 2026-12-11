import 'server-only';
import ICAL from 'ical.js';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { todayISO } from './format';
import { addDays } from './time';

// Each team member's own calendar (Google, Zoho, Outlook or iCloud) shown in Hub. They paste the calendar's private
// iCal link; Hub reads it every 15 minutes or so (from the uptime cron) and keeps the coming months in calendar_busy,
// one row per event per Lagos day. The owner sees titles; everyone else only "busy" (lib/calendar.ts).
// Not server actions: callers check the session first.

const PAST_DAYS = 31;          // kept so last month still shows
const FUTURE_DAYS = 184;       // about six months ahead
const MAX_ROWS = 5000;         // per person
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
export const SYNC_EVERY_MINUTES = 15;

const DAY = 86_400_000;
const LAGOS = 3_600_000;       // Lagos is UTC+1 all year

// Only calendar services' own addresses, so a pasted link can't make Hub fetch something on a private network.
const HOSTS = [
  /^calendar\.google\.com$/,
  /^calendar\.zoho\.(com|eu|in|com\.au|jp|ca|sa|uk|com\.cn)$/,
  /^outlook\.(office365|live|office)\.com$/,
  /^p\d+-caldav\.icloud\.com$/,
];
const allowedHost = (u: URL) =>
  (u.protocol === 'https:' && HOSTS.some((h) => h.test(u.hostname.toLowerCase())) && (u.port === '' || u.port === '443'))
  || (!!process.env.CALENDAR_TEST_HOST && u.protocol === 'http:' && u.host === process.env.CALENDAR_TEST_HOST); // the e2e tests' fake site only

/** The link as Hub will fetch it, or what's wrong with it. */
export function checkCalendarUrl(raw: string): { url: string } | { error: string } {
  const s = raw.trim().replace(/^webcals?:\/\//i, 'https://');
  let u: URL;
  try { u = new URL(s); } catch { return { error: 'Paste the whole link, starting with https:// (or webcal://).' }; }
  if (u.username || u.password) return { error: 'Leave any username and password out of the link.' };
  if (!allowedHost(u)) return { error: 'Hub can read private calendar links from Google Calendar, Zoho Calendar, Outlook and iCloud. That link is from somewhere else.' };
  return { url: u.toString() };
}

class SyncError extends Error {}

async function fetchCalendar(url: string): Promise<string> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    let res: Response;
    try {
      res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'text/calendar, */*' }, cache: 'no-store' });
    } catch (e) {
      const name = (e as { name?: string })?.name;
      throw new SyncError(name === 'TimeoutError' || name === 'AbortError' ? `The calendar didn't answer within ${TIMEOUT_MS / 1000} seconds.` : "Hub couldn't reach the calendar.");
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      const u = next ? new URL(next, current) : null;
      if (!u || !allowedHost(u)) throw new SyncError('The calendar sent Hub somewhere else. Copy the private iCal link again.');
      current = u.toString();
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new SyncError("The calendar says that link doesn't exist (it may have been reset). Copy the private iCal link again.");
    if (res.status === 401 || res.status === 403) throw new SyncError('The calendar refused the link. Check it is the private (secret) iCal address, and that sharing it is allowed on your account.');
    if (!res.ok || !res.body) throw new SyncError(`The calendar answered with an error (${res.status}). Hub will try again later.`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new SyncError('That calendar is too large for Hub to read (over 10 MB).'); }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new SyncError("That link didn't return a calendar. Make sure you copied the private iCal (.ics) address.");
    return text;
  }
  throw new SyncError('The calendar redirected too many times.');
}

// ---- reading the calendar

export type BusyRow = { day: string; start_time: string | null; end_time: string | null; title: string; location: string | null; busy: boolean };

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();
function zoneFormat(tz: string): Intl.DateTimeFormat | null {
  if (!fmtCache.has(tz)) {
    try {
      fmtCache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch { fmtCache.set(tz, null); }
  }
  return fmtCache.get(tz) ?? null;
}
function zoneOffset(f: Intl.DateTimeFormat, utc: number): number {
  const p = Object.fromEntries(f.formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utc / 1000) * 1000;
}

type Zones = Map<string, InstanceType<typeof ICAL.Timezone>>;

/** A wall-clock time in a calendar's time zone, as a UTC timestamp. Unknown or missing zones count as Lagos. */
function toUtc(t: InstanceType<typeof ICAL.Time>, tzid: string | null, zones: Zones): number {
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  if (t.zone?.tzid === 'UTC') return wall;
  if (tzid) {
    // IANA names first (Google and Zoho use them); some apps prefix them, e.g. /mozilla.org/20050126_1/Europe/London.
    for (const name of [tzid, tzid.split('/').slice(-2).join('/')]) {
      const f = zoneFormat(name);
      if (!f) continue;
      let utc = wall - zoneOffset(f, wall);
      const again = wall - zoneOffset(f, utc);
      if (again !== utc) utc = again;
      return utc;
    }
    // Otherwise (e.g. Outlook's "W. Europe Standard Time") the calendar's own VTIMEZONE definition.
    const z = zones.get(tzid);
    if (z) {
      try { return wall - z.utcOffset(t) * 1000; } catch { /* fall through */ }
    }
  }
  return wall - LAGOS;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const hhmm = (msIntoDay: number) => {
  const m = Math.round(msIntoDay / 60_000);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Every event in the calendar between two days (Lagos), repeats expanded, split into one row per day. */
export function readCalendar(text: string, from: string, to: string): BusyRow[] {
  let root: InstanceType<typeof ICAL.Component>;
  try { root = new ICAL.Component(ICAL.parse(text)); } catch { throw new SyncError("Hub couldn't read that calendar file."); }
  const zones: Zones = new Map();
  for (const v of root.getAllSubcomponents('vtimezone')) {
    const id = v.getFirstPropertyValue('tzid');
    if (typeof id === 'string') { try { zones.set(id, new ICAL.Timezone(v)); } catch { /* ignore a broken one */ } }
  }

  const masters = new Map<string, InstanceType<typeof ICAL.Event>>();
  const singles: InstanceType<typeof ICAL.Event>[] = [];
  const exceptions: InstanceType<typeof ICAL.Event>[] = [];
  for (const v of root.getAllSubcomponents('vevent')) {
    let ev: InstanceType<typeof ICAL.Event>;
    try { ev = new ICAL.Event(v); } catch { continue; }
    if (!ev.startDate) continue;
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else if (ev.isRecurring() && ev.uid) masters.set(ev.uid, ev);
    else singles.push(ev);
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex); else singles.push(ex);
  }

  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`) + DAY; // exclusive, in "Lagos wall-clock" ms
  const rows: BusyRow[] = [];

  const add = (item: InstanceType<typeof ICAL.Event>, start: InstanceType<typeof ICAL.Time>, end: InstanceType<typeof ICAL.Time>) => {
    const c = item.component;
    if (String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    const title = (item.summary ?? '').toString().trim().slice(0, 300);
    const location = (item.location ?? '').toString().trim().slice(0, 300) || null;
    const busy = String(c.getFirstPropertyValue('transp') ?? '').toUpperCase() !== 'TRANSPARENT';
    if (start.isDate) {
      const s = Date.UTC(start.year, start.month - 1, start.day);
      let e = end.isDate ? Date.UTC(end.year, end.month - 1, end.day) : s + DAY;
      if (e <= s) e = s + DAY;
      for (let d = Math.max(s, fromMs); d < Math.min(e, toMs) && rows.length < MAX_ROWS; d += DAY) {
        rows.push({ day: iso(d), start_time: null, end_time: null, title, location, busy });
      }
      return;
    }
    const startTz = c.getFirstProperty('dtstart')?.getParameter('tzid') as string | undefined;
    const endTz = (c.getFirstProperty('dtend')?.getParameter('tzid') as string | undefined) ?? startTz;
    const s = toUtc(start, startTz ?? null, zones) + LAGOS;
    const e = Math.max(s, toUtc(end, endTz ?? null, zones) + LAGOS);
    if (e < fromMs || s >= toMs) return;
    if (e === s) {
      const d = Math.floor(s / DAY) * DAY;
      rows.push({ day: iso(d), start_time: hhmm(s - d), end_time: null, title, location, busy });
      return;
    }
    for (let d = Math.floor(s / DAY) * DAY; d < e && rows.length < MAX_ROWS; d += DAY) {
      if (d < fromMs || d >= toMs) continue;
      const a = Math.max(s, d), b = Math.min(e, d + DAY);
      const whole = a === d && b === d + DAY;
      rows.push({ day: iso(d), start_time: whole ? null : hhmm(a - d), end_time: whole ? null : b === d + DAY ? '24:00' : hhmm(b - d), title, location, busy });
    }
  };

  for (const ev of singles) {
    if (rows.length >= MAX_ROWS) break;
    add(ev, ev.startDate, ev.endDate ?? ev.startDate);
  }
  // A repeat is expanded from its first date; the end of the window (plus a day for time zones) stops it.
  const stopAt = toMs + DAY;
  for (const ev of masters.values()) {
    const it = ev.iterator();
    for (let n = 0, next = it.next(); next && n < 50_000 && rows.length < MAX_ROWS; n++, next = it.next()) {
      if (Date.UTC(next.year, next.month - 1, next.day) > stopAt) break;
      const o = ev.getOccurrenceDetails(next);
      add(o.item, o.startDate, o.endDate ?? o.startDate);
    }
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || (a.start_time ?? '').localeCompare(b.start_time ?? ''));
}

const windowDays = () => { const today = todayISO(); return { from: addDays(today, -PAST_DAYS), to: addDays(today, FUTURE_DAYS) }; };

async function store(source: { id: number; user_id: number }, rows: BusyRow[]) {
  await db().begin(async (tx) => {
    await tx`delete from calendar_busy where source_id = ${source.id}`;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map((r) => ({ user_id: source.user_id, source_id: source.id, ...r }));
      await tx`insert into calendar_busy ${tx(chunk, 'user_id', 'source_id', 'day', 'start_time', 'end_time', 'title', 'location', 'busy')}`;
    }
    await tx`update calendar_sources set checked_at = now(), synced_at = now(), error = null, event_count = ${rows.length} where id = ${source.id}`;
  });
}

// ---- the person's calendars

export const MAX_CALENDARS = 5;

/** "Google", "Zoho", "Outlook" or "iCloud" from the link's host, for a calendar saved without a name. */
export function serviceName(host: string): string {
  if (host.includes('google')) return 'Google';
  if (host.includes('zoho')) return 'Zoho';
  if (host.includes('outlook')) return 'Outlook';
  if (host.includes('icloud')) return 'iCloud';
  return 'Calendar';
}

export type CalendarSource = { id: number; name: string; host: string; added_at: Date; checked_at: Date | null; synced_at: Date | null; error: string | null; event_count: number };

export async function listCalendarSources(userId: number): Promise<CalendarSource[]> {
  const rows = await db()<CalendarSource[]>`select id, name, host, added_at, checked_at, synced_at, error, event_count
    from calendar_sources where user_id = ${userId} order by added_at, id`;
  return rows.map((r) => ({ ...r, name: r.name || serviceName(r.host) }));
}

/** Reads the calendar first and only keeps the link if that worked. Returns how many entries it found, or the problem. */
export async function addCalendarSource(userId: number, raw: string, name: string): Promise<{ count: number; name: string } | { error: string }> {
  const checked = checkCalendarUrl(raw);
  if ('error' in checked) return checked;
  const sql = db();
  const existing = await sql<{ url_enc: string }[]>`select url_enc from calendar_sources where user_id = ${userId}`;
  if (existing.length >= MAX_CALENDARS) return { error: `You can connect up to ${MAX_CALENDARS} calendars. Remove one first.` };
  if (existing.some((e) => { try { return decrypt(e.url_enc) === checked.url; } catch { return false; } })) return { error: 'That calendar is already connected.' };
  let rows: BusyRow[];
  try {
    const { from, to } = windowDays();
    rows = readCalendar(await fetchCalendar(checked.url), from, to);
  } catch (e) {
    if (e instanceof SyncError) return { error: e.message };
    throw e;
  }
  const host = new URL(checked.url).hostname;
  const label = name.trim().slice(0, 60) || serviceName(host);
  const [src] = await sql<{ id: number; user_id: number }[]>`insert into calendar_sources (user_id, url_enc, host, name)
    values (${userId}, ${encrypt(checked.url)}, ${host}, ${label}) returning id, user_id`;
  await store(src, rows);
  return { count: rows.length, name: label };
}

/** Removes one of the person's calendars and what Hub read from it (calendar_busy rows go with it). */
export async function removeCalendarSource(userId: number, id: number): Promise<boolean> {
  return (await db()`delete from calendar_sources where id = ${id} and user_id = ${userId} returning id`).length > 0;
}

/** Reads one calendar again. Keeps what it had when the calendar can't be read, and records why. */
async function syncSource(id: number): Promise<boolean> {
  const sql = db();
  const [src] = await sql<{ id: number; user_id: number; url_enc: string }[]>`select id, user_id, url_enc from calendar_sources where id = ${id}`;
  if (!src) return false;
  try {
    const { from, to } = windowDays();
    await store(src, readCalendar(await fetchCalendar(decrypt(src.url_enc)), from, to));
    return true;
  } catch (e) {
    const message = e instanceof SyncError ? e.message : 'Something went wrong reading the calendar. Hub will try again later.';
    if (!(e instanceof SyncError)) console.error('calendar sync failed', e);
    await sql`update calendar_sources set checked_at = now(), error = ${message} where id = ${id}`;
    return false;
  }
}

/** "Update now" on one of the person's own calendars (the id is checked against them). */
export async function refreshCalendarSource(userId: number, id: number): Promise<{ count: number } | { error: string }> {
  const [src] = await db()<{ checked_at: Date | null }[]>`select checked_at from calendar_sources where id = ${id} and user_id = ${userId}`;
  if (!src) return { error: 'That calendar is no longer connected.' };
  if (src.checked_at && Date.now() - new Date(src.checked_at).getTime() < 60_000) return { error: 'Hub read that calendar less than a minute ago. Try again shortly.' };
  const ok = await syncSource(id);
  const [after] = await db()<{ event_count: number; error: string | null }[]>`select event_count, error from calendar_sources where id = ${id}`;
  return ok ? { count: after?.event_count ?? 0 } : { error: after?.error ?? "Hub couldn't read that calendar." };
}

/** Calendars not read for 15 minutes, for active team members, a few at a time (called from the uptime cron). */
export async function syncDueCalendars(): Promise<{ synced: number; failed: number }> {
  const due = await db()<{ id: number }[]>`
    select s.id from calendar_sources s join users u on u.id = s.user_id
    where u.kind = 'staff' and u.active and (s.checked_at is null or s.checked_at < now() - make_interval(mins => ${SYNC_EVERY_MINUTES - 1}))
    order by s.checked_at nulls first limit 10`;
  const results = await Promise.all(due.map((d) => syncSource(d.id)));
  return { synced: results.filter(Boolean).length, failed: results.filter((r) => !r).length };
}
