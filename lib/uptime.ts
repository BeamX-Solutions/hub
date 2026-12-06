import 'server-only';
import net from 'node:net';
import tls from 'node:tls';
import { db } from './db';
import { sendMail } from './email';
import { fmtDateTime, fmtDayYear, todayISO } from './format';
import { staffEmails } from './notify';

// Uptime monitoring. An external scheduler (cron-job.org on Vercel Hobby) calls /api/cron/uptime every 5 minutes,
// which runs runChecks(). A site goes "down" after DOWN_AFTER failed checks in a row; that opens an outage and
// emails the team once, and the first good check afterwards closes it and emails again.
// Not server actions: callers check the session first.

export const DOWN_AFTER = 2;
const TIMEOUT_MS = 10_000;
const SSL_WARN_DAYS = 14;

export type MonitorStatus = 'unknown' | 'up' | 'down';
export type Monitor = {
  id: number; client_id: number | null; client_name: string | null; project_id: number | null; project_name: string | null;
  name: string; url: string; keyword: string | null; visible_to_client: boolean; paused_at: Date | null;
  status: MonitorStatus; fail_streak: number; failing_since: Date | null; last_checked_at: Date | null; last_ms: number | null;
  last_error: string | null; ssl_expires_on: Date | null; created_at: Date;
};
export type MonitorWithUptime = Monitor & { uptime: number | null };

const SELECT = `select m.*, c.name as client_name, p.name as project_name
  from monitors m left join clients c on c.id = m.client_id left join projects p on p.id = m.project_id`;

// ---- uptime maths: the share of a window not covered by outages (the window starts when the site was added)

type Window = { from: Date; to: Date };
export type UptimeRow = { monitor_id: number; pct: number | null; outages: number; down_minutes: number };

export async function uptimeFor(ids: number[], w: Window): Promise<Map<number, UptimeRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db()<{ monitor_id: number; window_s: number; down_s: number; outages: number; checked: boolean }[]>`
    select m.id as monitor_id,
      greatest(extract(epoch from (least(${w.to}::timestamptz, now()) - greatest(${w.from}::timestamptz, m.created_at))), 0)::float as window_s,
      coalesce(o.down_s, 0)::float as down_s, coalesce(o.n, 0)::int as outages,
      exists (select 1 from monitor_checks k where k.monitor_id = m.id) or m.last_checked_at is not null as checked
    from monitors m
    left join lateral (
      select sum(extract(epoch from (least(coalesce(x.ended_at, now()), ${w.to}::timestamptz) - greatest(x.started_at, ${w.from}::timestamptz)))) as down_s,
             count(*) as n
      from monitor_outages x
      where x.monitor_id = m.id and x.started_at < ${w.to}::timestamptz and coalesce(x.ended_at, now()) > ${w.from}::timestamptz
    ) o on true
    where m.id = any(${ids}::int[])`;
  return new Map(rows.map((r) => [r.monitor_id, {
    monitor_id: r.monitor_id,
    pct: r.checked && r.window_s > 0 ? Math.max(0, Math.min(100, 100 * (1 - r.down_s / r.window_s))) : null,
    outages: r.outages,
    down_minutes: Math.round(r.down_s / 60),
  }]));
}

export const last30Days = (): Window => ({ from: new Date(Date.now() - 30 * 864e5), to: new Date() });
/** A calendar month in Lagos (UTC+1 all year). */
export function monthWindow(month: string): Window {
  const [y, m] = month.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  return { from: new Date(`${month}-01T00:00:00+01:00`), to: new Date(`${next}-01T00:00:00+01:00`) };
}

export const fmtPct = (p: number | null) => (p == null ? '–' : p >= 99.995 ? '100%' : `${(Math.floor(p * 100) / 100).toFixed(2)}%`);
export function fmtDuration(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h < 48) return m ? `${h} h ${m} min` : `${h} h`;
  return `${Math.round(h / 24)} days`;
}

// ---- reads

export async function listMonitors(f: { clientId?: number | null; clientView?: boolean } = {}): Promise<MonitorWithUptime[]> {
  const sql = db();
  const rows = await sql<Monitor[]>`${sql.unsafe(SELECT)}
    where true
      ${f.clientId ? sql`and m.client_id = ${f.clientId}` : sql``}
      ${f.clientView ? sql`and m.visible_to_client and m.paused_at is null` : sql``}
    order by (m.status = 'down' and m.paused_at is null) desc, m.paused_at is not null, lower(m.name)`;
  const up = await uptimeFor(rows.map((r) => r.id), last30Days());
  return rows.map((r) => ({ ...r, uptime: up.get(r.id)?.pct ?? null }));
}

export async function getMonitor(id: number): Promise<Monitor | null> {
  const sql = db();
  const [row] = await sql<Monitor[]>`${sql.unsafe(SELECT)} where m.id = ${id}`;
  return row ?? null;
}

export async function recentChecks(id: number, limit = 48) {
  return db()<{ checked_at: Date; ok: boolean; ms: number | null; status_code: number | null; error: string | null }[]>`
    select checked_at, ok, ms, status_code, error from monitor_checks where monitor_id = ${id} order by checked_at desc limit ${limit}`;
}

export async function outagesFor(id: number, limit = 20) {
  return db()<{ id: number; started_at: Date; ended_at: Date | null; cause: string | null }[]>`
    select id, started_at, ended_at, cause from monitor_outages where monitor_id = ${id} order by started_at desc limit ${limit}`;
}

/** When the scheduler last ran (latest check of any active site), to spot a missing cron-job.org setup. */
export async function lastRunAt(): Promise<Date | null> {
  const [r] = await db()`select max(last_checked_at) as at from monitors where paused_at is null`;
  return r.at ?? null;
}

/** Sites in a client's monthly report: uptime for the month and its outages. */
export async function uptimeForMonth(clientId: number, month: string) {
  const w = monthWindow(month);
  const sites = await db()<{ id: number; name: string; url: string }[]>`
    select id, name, url from monitors where client_id = ${clientId} and visible_to_client and created_at < ${w.to}
    order by lower(name)`;
  const up = await uptimeFor(sites.map((s) => s.id), w);
  return sites.map((s) => ({ ...s, ...(up.get(s.id) ?? { pct: null, outages: 0, down_minutes: 0 }) }));
}

// ---- status pages (lib/status.ts): uptime per day and recent outages, for sites a client can see

export type DayBar = { day: string; pct: number | null; down_seconds: number; down_minutes: number };

/** Uptime for each of the last `days` days in Lagos (today last). pct is null for days before the site was added. */
export async function dailyUptime(ids: number[], days = 90): Promise<Map<number, DayBar[]>> {
  if (ids.length === 0) return new Map();
  const t0 = Date.parse(`${todayISO()}T00:00:00Z`);
  const list = Array.from({ length: days }, (_, i) => new Date(t0 - (days - 1 - i) * 864e5).toISOString().slice(0, 10));
  const rows = await db()<{ monitor_id: number; i: number; window_s: number; down_s: number; checked: boolean }[]>`
    select m.id as monitor_id, d.i::int as i,
      greatest(extract(epoch from (least(d.f + interval '1 day', now()) - greatest(d.f, m.created_at))), 0)::float as window_s,
      coalesce((select sum(extract(epoch from (least(coalesce(x.ended_at, now()), d.f + interval '1 day') - greatest(x.started_at, d.f))))
        from monitor_outages x
        where x.monitor_id = m.id and x.started_at < d.f + interval '1 day' and coalesce(x.ended_at, now()) > d.f), 0)::float as down_s,
      m.last_checked_at is not null as checked
    from monitors m cross join unnest(${list.map((d) => `${d}T00:00:00+01:00`)}::timestamptz[]) with ordinality as d(f, i)
    where m.id = any(${ids}::int[])
    order by m.id, d.i`;
  const out = new Map<number, DayBar[]>();
  for (const r of rows) {
    const bars = out.get(r.monitor_id) ?? [];
    bars.push({
      day: list[r.i - 1],
      pct: r.checked && r.window_s > 0 ? Math.max(0, Math.min(100, 100 * (1 - r.down_s / r.window_s))) : null,
      down_seconds: r.down_s,
      down_minutes: Math.round(r.down_s / 60),
    });
    out.set(r.monitor_id, bars);
  }
  return out;
}

/** The latest outages of these sites within the last `days` days, newest first. */
export async function recentOutages(ids: number[], days = 90, limit = 10) {
  if (ids.length === 0) return [];
  return db()<{ id: number; monitor_id: number; started_at: Date; ended_at: Date | null }[]>`
    select id, monitor_id, started_at, ended_at from monitor_outages
    where monitor_id = any(${ids}::int[]) and coalesce(ended_at, now()) > now() - make_interval(days => ${days})
    order by started_at desc limit ${limit}`;
}

// ---- writes

export type MonitorInput = {
  clientId: number | null; projectId: number | null; name: string; url: string; keyword: string | null; visibleToClient: boolean;
};

export async function createMonitor(m: MonitorInput, userId: number): Promise<number> {
  const [row] = await db()`
    insert into monitors (client_id, project_id, name, url, keyword, visible_to_client, created_by)
    values (${m.clientId}, ${m.projectId}, ${m.name}, ${m.url}, ${m.keyword}, ${m.visibleToClient}, ${userId}) returning id`;
  return row.id;
}

/** Saves changes. A new address starts afresh: status, SSL details and any open outage are reset. */
export async function updateMonitor(id: number, m: MonitorInput) {
  await db().begin(async (sql) => {
    const [old] = await sql`select url from monitors where id = ${id} for update`;
    const moved = old && old.url !== m.url;
    await sql`update monitors set client_id = ${m.clientId}, project_id = ${m.projectId}, name = ${m.name}, url = ${m.url},
      keyword = ${m.keyword}, visible_to_client = ${m.visibleToClient}, updated_at = now() where id = ${id}`;
    if (moved) {
      await sql`update monitor_outages set ended_at = now() where monitor_id = ${id} and ended_at is null`;
      await sql`update monitors set status = 'unknown', fail_streak = 0, failing_since = null, last_error = null,
        ssl_expires_on = null, ssl_checked_at = null, ssl_alerted_for = null where id = ${id}`;
    }
  });
}

/** Pausing (e.g. during planned work) closes any open outage; nothing is checked until it is resumed. */
export async function setPaused(id: number, paused: boolean) {
  await db().begin(async (sql) => {
    if (paused) {
      await sql`update monitor_outages set ended_at = now() where monitor_id = ${id} and ended_at is null`;
      await sql`update monitors set paused_at = now(), status = 'unknown', fail_streak = 0, failing_since = null, updated_at = now() where id = ${id}`;
    } else {
      await sql`update monitors set paused_at = null, updated_at = now() where id = ${id}`;
    }
  });
}

export async function deleteMonitor(id: number) {
  await db()`delete from monitors where id = ${id}`;
}

// ---- checking

/** Refuses addresses on this machine or a private network, so the checker can't be pointed inwards. */
export function publicTarget(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return 'Enter a full web address, e.g. https://acmeltd.ng'; }
  if (!/^https?:$/.test(u.protocol)) return 'Only http:// and https:// addresses can be checked.';
  if (u.username || u.password) return 'Leave the username and password out of the address.';
  if (process.env.UPTIME_TEST_HOST && u.host === process.env.UPTIME_TEST_HOST) return null; // the e2e tests' fake site only
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.') && !net.isIP(host)) {
    return 'That address is not on the public internet.';
  }
  const v = net.isIP(host);
  if (v === 4) {
    const [a, b] = host.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) {
      return 'That address is not on the public internet.';
    }
  }
  if (v === 6 && (host === '::1' || host === '::' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith('::ffff:'))) {
    return 'That address is not on the public internet.';
  }
  return null;
}

type Result = { ok: boolean; ms: number | null; status: number | null; error: string | null };

function describe(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return `No response within ${TIMEOUT_MS / 1000} seconds`;
  const code = err?.cause?.code ?? '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return "The domain doesn't resolve (DNS)";
  if (code === 'ECONNREFUSED') return 'Connection refused';
  if (code === 'ECONNRESET') return 'Connection reset';
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'Connection timed out';
  if (code === 'CERT_HAS_EXPIRED') return 'The SSL certificate has expired';
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(code)) return `SSL certificate problem (${code})`;
  return (err?.cause?.message ?? err?.message ?? 'Request failed').slice(0, 200);
}

/** One request to the site: OK means a non-error status within the time limit, and the keyword on the page if set. */
export async function checkUrl(url: string, keyword: string | null): Promise<Result> {
  const blocked = publicTarget(url);
  if (blocked) return { ok: false, ms: null, status: null, error: blocked };
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'BeamX-Hub-Uptime/1.0 (+https://beamxsolutions.com)', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    });
    const ms = Math.round(performance.now() - t0);
    if (res.status >= 400) { await res.body?.cancel(); return { ok: false, ms, status: res.status, error: `The site answered with an error (HTTP ${res.status})` }; }
    if (keyword) {
      const text = (await res.text()).slice(0, 3_000_000);
      if (!text.toLowerCase().includes(keyword.toLowerCase())) return { ok: false, ms, status: res.status, error: `"${keyword}" is missing from the page` };
    } else {
      await res.body?.cancel();
    }
    return { ok: true, ms, status: res.status, error: null };
  } catch (e) {
    return { ok: false, ms: null, status: null, error: describe(e) };
  }
}

/** Expiry date of the site's SSL certificate (https only), or null if it can't be read. */
export function sslExpiry(url: string): Promise<Date | null> {
  const u = new URL(url);
  if (u.protocol !== 'https:') return Promise.resolve(null);
  return new Promise((resolve) => {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const socket = tls.connect({ host, port: Number(u.port) || 443, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: false, timeout: 8000 }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      resolve(cert?.valid_to ? new Date(cert.valid_to) : null);
    });
    socket.on('error', () => resolve(null));
    socket.on('timeout', () => { socket.destroy(); resolve(null); });
  });
}

type Event = { kind: 'down' | 'up'; m: Monitor; since: Date; error: string | null; streak: number };

/** Saves a check and moves the site between up and down. Returns what changed, if anything. */
async function record(m: Monitor, r: Result): Promise<Event | null> {
  return db().begin(async (sql) => {
    await sql`insert into monitor_checks (monitor_id, ok, ms, status_code, error) values (${m.id}, ${r.ok}, ${r.ms}, ${r.status}, ${r.error})`;
    const [cur] = await sql<{ status: MonitorStatus; fail_streak: number; failing_since: Date | null; paused_at: Date | null }[]>`
      select status, fail_streak, failing_since, paused_at from monitors where id = ${m.id} for update`;
    if (!cur || cur.paused_at) return null;
    if (r.ok) {
      await sql`update monitors set status = 'up', fail_streak = 0, failing_since = null, last_checked_at = now(), last_ms = ${r.ms}, last_error = null where id = ${m.id}`;
      if (cur.status !== 'down') return null;
      const [o] = await sql`update monitor_outages set ended_at = now() where monitor_id = ${m.id} and ended_at is null returning started_at`;
      return { kind: 'up', m, since: o?.started_at ?? cur.failing_since ?? new Date(), error: null, streak: 0 };
    }
    const streak = cur.fail_streak + 1;
    const since = cur.failing_since ?? new Date();
    const goesDown = streak >= DOWN_AFTER && cur.status !== 'down';
    await sql`update monitors set fail_streak = ${streak}, failing_since = ${since}, last_checked_at = now(), last_ms = ${r.ms}, last_error = ${r.error},
      status = ${goesDown ? 'down' : cur.status} where id = ${m.id}`;
    if (!goesDown) return null;
    await sql`insert into monitor_outages (monitor_id, started_at, cause) values (${m.id}, ${since}, ${r.error}) on conflict do nothing`;
    return { kind: 'down', m, since, error: r.error, streak };
  });
}

async function announce(e: Event) {
  const who = e.m.client_name ? ` (${e.m.client_name})` : '';
  if (e.kind === 'down') {
    await sendMail({
      to: await staffEmails(),
      subject: `[BeamX Hub] Down: ${e.m.name}${who}`,
      heading: `${e.m.name} is down`,
      lines: [`${e.m.url} has failed ${e.streak} checks in a row, since ${fmtDateTime(e.since)}.`, `Last error: ${e.error ?? 'unknown'}`, 'You will get another email when it is back up.'],
      action: { label: 'Open in Hub', path: `/team/uptime/${e.m.id}` },
    });
  } else {
    const minutes = Math.round((Date.now() - new Date(e.since).getTime()) / 60000);
    await sendMail({
      to: await staffEmails(),
      subject: `[BeamX Hub] Back up: ${e.m.name}${who}`,
      heading: `${e.m.name} is back up`,
      lines: [`${e.m.url} is responding again. It was down for about ${fmtDuration(minutes)}.`],
      action: { label: 'Open in Hub', path: `/team/uptime/${e.m.id}` },
    });
  }
}

/** Reads the SSL expiry about once a day, and warns the team once per certificate when it's close. */
async function checkSsl(m: Monitor & { ssl_checked_at?: Date | null; ssl_alerted_for?: Date | null }) {
  if (!m.url.startsWith('https://')) return;
  if (m.ssl_checked_at && Date.now() - new Date(m.ssl_checked_at).getTime() < 20 * 3600e3) return;
  const expires = await sslExpiry(m.url);
  const day = expires ? expires.toISOString().slice(0, 10) : null;
  const [row] = await db()`update monitors set ssl_expires_on = ${day}, ssl_checked_at = now() where id = ${m.id} returning ssl_alerted_for`;
  if (!expires || !day) return;
  const daysLeft = Math.floor((expires.getTime() - Date.now()) / 864e5);
  const alerted = row?.ssl_alerted_for ? new Date(row.ssl_alerted_for).toISOString().slice(0, 10) : null;
  if (daysLeft > SSL_WARN_DAYS || alerted === day) return;
  const claimed = await db()`update monitors set ssl_alerted_for = ${day} where id = ${m.id} and ssl_alerted_for is distinct from ${day}::date returning id`;
  if (!claimed.length) return;
  await sendMail({
    to: await staffEmails(),
    subject: `[BeamX Hub] SSL certificate ${daysLeft < 0 ? 'expired' : 'expiring'}: ${m.name}`,
    heading: `SSL certificate for ${m.name}`,
    lines: [daysLeft < 0
      ? `The certificate for ${m.url} expired on ${fmtDayYear(expires)}. Visitors will see a security warning.`
      : `The certificate for ${m.url} expires on ${fmtDayYear(expires)} (${daysLeft === 0 ? 'today' : `in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`}). Auto-renewal may have failed.`],
    action: { label: 'Open in Hub', path: `/team/uptime/${m.id}` },
  });
}

async function checkAndRecord(m: Monitor): Promise<Event | null> {
  const r = await checkUrl(m.url, m.keyword);
  const event = await record(m, r);
  if (event) await announce(event);
  if (r.ok) await checkSsl(m).catch((e) => console.error('ssl check failed', m.id, e));
  return event;
}

/** The scheduled run: checks every active site not checked in the last couple of minutes, 8 at a time. */
export async function runChecks(): Promise<{ checked: number; down: number; changes: string[] }> {
  const due = await db()<Monitor[]>`
    select * from monitors where paused_at is null and (last_checked_at is null or last_checked_at < now() - interval '150 seconds') order by id`;
  const changes: string[] = [];
  let i = 0;
  const worker = async () => {
    while (i < due.length) {
      const m = due[i++];
      try {
        const e = await checkAndRecord(m);
        if (e) changes.push(`${e.kind}: ${m.name}`);
      } catch (err) {
        console.error('uptime check failed', m.id, err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, due.length) }, worker));
  await db()`delete from monitor_checks where checked_at < now() - interval '30 days'`;
  const [{ down }] = await db()`select count(*)::int as down from monitors where status = 'down' and paused_at is null`;
  return { checked: due.length, down, changes };
}

/** "Check now" on a site's page. */
export async function checkNow(id: number): Promise<Result & { event: Event | null }> {
  const m = await getMonitor(id);
  if (!m) return { ok: false, ms: null, status: null, error: 'Not found', event: null };
  const r = await checkUrl(m.url, m.keyword);
  const event = m.paused_at ? null : await record(m, r);
  if (event) await announce(event);
  if (r.ok && !m.paused_at) await checkSsl({ ...m, ssl_checked_at: null }).catch(() => {});
  return { ...r, event };
}
