import 'server-only';
import { randomBytes } from 'node:crypto';
import { db } from './db';
import { dailyUptime, listMonitors, recentOutages, type DayBar, type MonitorStatus } from './uptime';

// Status pages: what a client's sites are doing now and over the last 90 days. Signed-in clients see it at
// /portal/status. A client can also have a public page at /status/<token> to share with their own customers; it is
// off until staff or the client admin turn it on, and it shows only site names and up/down history (no addresses,
// errors or anything internal). Only sites marked "show to client" and not paused appear on either.
// Not server actions: callers check the session first (the public page checks the token).

export const STATUS_DAYS = 90;

export type StatusSite = {
  id: number; name: string; url: string; status: MonitorStatus; uptime30: number | null; uptime90: number | null; bars: DayBar[];
};
export type StatusOutage = { id: number; site: string; started_at: Date; ended_at: Date | null };
export type StatusBoardData = { sites: StatusSite[]; outages: StatusOutage[] };

export async function statusBoard(clientId: number): Promise<StatusBoardData> {
  const monitors = await listMonitors({ clientId, clientView: true });
  const ids = monitors.map((m) => m.id);
  const [bars, outages] = await Promise.all([dailyUptime(ids, STATUS_DAYS), recentOutages(ids, STATUS_DAYS, 10)]);
  const sites = monitors.map((m) => {
    const b = bars.get(m.id) ?? [];
    return { id: m.id, name: m.name, url: m.url, status: m.status, uptime30: m.uptime, uptime90: averageUptime(b), bars: b };
  });
  const names = new Map(sites.map((s) => [s.id, s.name]));
  return { sites, outages: outages.map((o) => ({ id: o.id, site: names.get(o.monitor_id) ?? '', started_at: o.started_at, ended_at: o.ended_at })) };
}

/** Average of the days that count, weighted equally (days before the site was added are left out). */
function averageUptime(bars: DayBar[]): number | null {
  const days = bars.filter((b) => b.pct != null);
  return days.length ? days.reduce((n, b) => n + (b.pct as number), 0) / days.length : null;
}

// ---- the public link

export async function statusToken(clientId: number): Promise<string | null> {
  const [r] = await db()`select status_token from clients where id = ${clientId}`;
  return r?.status_token ?? null;
}

/** Turns the public page on with a new link (an old link stops working), or off. Returns the new token. */
export async function setPublicStatus(clientId: number, on: boolean): Promise<string | null> {
  const token = on ? randomBytes(16).toString('base64url') : null;
  await db()`update clients set status_token = ${token} where id = ${clientId}`;
  return token;
}

/** The client a public status link belongs to. Archived clients' pages are off. */
export async function clientForStatusToken(token: string): Promise<{ id: number; name: string } | null> {
  if (!/^[\w-]{16,64}$/.test(token)) return null;
  const [r] = await db()<{ id: number; name: string }[]>`select id, name from clients where status_token = ${token} and status <> 'archived'`;
  return r ?? null;
}
