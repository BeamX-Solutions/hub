import 'server-only';
import { createHash } from 'node:crypto';
import { db } from './db';
import { sendMail } from './email';

// Error tracking without a third-party service. Errors are grouped by fingerprint (kind of error + message + route);
// each group is one row with a count. Admins are emailed when a group first appears, or comes back after being
// marked fixed, and at most once every 6 hours per group after that.

export type ErrorInput = {
  source: 'server' | 'browser'; name?: string | null; message: string; route?: string | null; method?: string | null;
  digest?: string | null; stack?: string | null;
  /** Record it without emailing the admins (used for failed emails, which could fail again). */
  quiet?: boolean;
};

const EMAIL_EVERY_HOURS = 6;
// Numbers, ids and hex strings change between occurrences of the same error; strip them so repeats group together.
const normalise = (s: string) => s.replace(/\b[0-9a-f]{8,}\b/gi, '#').replace(/\d+/g, '#').slice(0, 300);

export async function recordError(e: ErrorInput) {
  const message = (e.message || 'Unknown error').split('\n')[0].slice(0, 500);
  const route = e.route?.slice(0, 200) ?? null;
  const fingerprint = createHash('sha256').update(`${e.source}|${e.name ?? ''}|${normalise(message)}|${route ?? ''}`).digest('hex').slice(0, 32);
  const sql = db();
  const [row] = await sql<{ id: number; count: number; notify: boolean }[]>`
    insert into app_errors (fingerprint, source, name, message, route, method, digest, stack)
    values (${fingerprint}, ${e.source}, ${e.name?.slice(0, 100) ?? null}, ${message}, ${route}, ${e.method?.slice(0, 10) ?? null},
            ${e.digest?.slice(0, 100) ?? null}, ${e.stack?.slice(0, 4000) ?? null})
    on conflict (fingerprint) do update set count = app_errors.count + 1, last_seen = now(), message = excluded.message,
      digest = coalesce(excluded.digest, app_errors.digest), stack = coalesce(excluded.stack, app_errors.stack),
      resolved_at = null
    returning id, count,
      (emailed_at is null or resolved_at is not null or emailed_at < now() - make_interval(hours => ${EMAIL_EVERY_HOURS})) as notify`;
  if (!row?.notify || e.quiet) return;
  // Claim the email so two instances don't both send it.
  const claimed = await sql`update app_errors set emailed_at = now() where id = ${row.id}
    and (emailed_at is null or emailed_at < now() - interval '1 minute') returning id`;
  if (!claimed.length) return;
  const admins = await sql<{ email: string }[]>`select email from users where kind = 'staff' and role = 'admin' and active and password_hash is not null`;
  await sendMail({
    to: admins.map((a) => a.email),
    subject: `[BeamX Hub] Error${route ? ` on ${route}` : ''}: ${message.slice(0, 80)}`,
    heading: row.count > 1 ? `An error happened again (${row.count} times so far)` : 'Something broke in Hub',
    lines: [`${e.source === 'browser' ? 'In a browser' : 'On the server'}${route ? `, on ${route}` : ''}:`, message,
      `You won't get another email about this error for ${EMAIL_EVERY_HOURS} hours, unless you mark it fixed and it comes back.`],
    action: { label: 'See errors in Hub', path: '/team/errors' },
  });
}

/** Never lets error reporting itself throw. */
export async function recordErrorSafely(e: ErrorInput) {
  try { await recordError(e); } catch (err) { console.error('could not record error', err); }
}

export type AppError = {
  id: number; source: 'server' | 'browser'; name: string | null; message: string; route: string | null; method: string | null;
  digest: string | null; stack: string | null; count: number; first_seen: Date; last_seen: Date; resolved_at: Date | null;
};

export async function listErrors(view: 'open' | 'fixed'): Promise<AppError[]> {
  const sql = db();
  return sql<AppError[]>`select id, source, name, message, route, method, digest, stack, count, first_seen, last_seen, resolved_at
    from app_errors where ${view === 'open' ? sql`resolved_at is null` : sql`resolved_at is not null`} order by last_seen desc limit 200`;
}

export async function countOpenErrors(): Promise<number> {
  const [r] = await db()`select count(*)::int as n from app_errors where resolved_at is null`;
  return r.n;
}

export async function setResolved(id: number | 'all', resolved: boolean) {
  const sql = db();
  if (id === 'all') await sql`update app_errors set resolved_at = now() where resolved_at is null`;
  else await sql`update app_errors set resolved_at = ${resolved ? sql`now()` : null} where id = ${id}`;
}

export async function deleteFixedErrors() {
  await db()`delete from app_errors where resolved_at is not null`;
}
