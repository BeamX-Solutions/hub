import 'server-only';
import { headers } from 'next/headers';
import { db } from './db';

// Throttling for sign-in, password reset and password change. Each limit is a key (who) and how many attempts are
// allowed per window. Attempts are stored in auth_attempts, so the limit holds across all of Vercel's instances.

export type Limit = { key: string; max: number };

/** The visitor's IP. On Vercel, x-forwarded-for is set by Vercel itself, so the first entry can be trusted. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? 'unknown').trim().slice(0, 64);
}

/** True if any of the limits has been reached within the last `minutes`. */
export async function isLimited(limits: Limit[], minutes: number): Promise<boolean> {
  if (limits.length === 0) return false;
  const rows = await db()<{ key: string; n: number }[]>`
    select key, count(*)::int as n from auth_attempts
    where key = any(${limits.map((l) => l.key)}::text[]) and created_at > now() - make_interval(mins => ${minutes})
    group by key`;
  return limits.some((l) => (rows.find((r) => r.key === l.key)?.n ?? 0) >= l.max);
}

export async function recordAttempt(keys: string[]) {
  const sql = db();
  await sql`insert into auth_attempts (key) select unnest(${keys}::text[])`;
  if (Math.random() < 0.05) await sql`delete from auth_attempts where created_at < now() - interval '1 day'`;
}

export async function clearAttempts(key: string) {
  await db()`delete from auth_attempts where key = ${key}`;
}
