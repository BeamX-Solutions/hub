import 'server-only';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db';
import type { UserRole } from './labels';
import type { Kind } from './session';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type User = {
  id: number;
  email: string;
  name: string;
  kind: Kind;
  role: UserRole;
  client_id: number | null;
  active: boolean;
  session_epoch: number;
  last_login_at: Date | null;
  created_at: Date;
  has_password: boolean;
  totp_enabled: boolean;
};

export const MIN_PASSWORD = 10;
const cols = (sql: ReturnType<typeof db>) => sql`id, email, name, kind, role, client_id, active, session_epoch, last_login_at, created_at, (password_hash is not null) as has_password, (totp_enabled_at is not null) as totp_enabled`;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

// A real hash to compare against when the email does not exist, so timing does not reveal it.
const dummyHash = hashPassword(randomBytes(12).toString('hex'));

export async function getUser(id: number): Promise<User | null> {
  const sql = db();
  const [row] = await sql<User[]>`select ${cols(sql)} from users where id = ${id}`;
  return row ?? null;
}

export async function getUserByEmail(email: string): Promise<User | null> {
  const sql = db();
  const [row] = await sql<User[]>`select ${cols(sql)} from users where lower(email) = ${email.toLowerCase()}`;
  return row ?? null;
}

export async function listStaff(): Promise<User[]> {
  const sql = db();
  return sql<User[]>`select ${cols(sql)} from users where kind = 'staff' order by active desc, lower(name)`;
}

export async function listClientUsers(clientId: number): Promise<User[]> {
  const sql = db();
  return sql<User[]>`select ${cols(sql)} from users where client_id = ${clientId} order by active desc, lower(name)`;
}

/** Returns the active user these credentials belong to, or null. */
export async function findLogin(email: string, password: string): Promise<User | null> {
  const sql = db();
  const [row] = await sql<(User & { password_hash: string | null })[]>`
    select ${cols(sql)}, password_hash from users where lower(email) = ${email.toLowerCase()}`;
  const ok = await checkPassword(password, row?.password_hash ?? (await dummyHash));
  if (!row || !row.password_hash || !ok || !row.active) return null;
  if (row.kind === 'client') {
    const [c] = await sql`select status from clients where id = ${row.client_id}`;
    if (!c || c.status === 'archived') return null;
  }
  await sql`update users set last_login_at = now() where id = ${row.id}`;
  const { password_hash: _, ...user } = row;
  return user;
}

export async function createUser(u: { email: string; name: string; kind: Kind; role: UserRole; clientId: number | null }): Promise<User> {
  const sql = db();
  const [row] = await sql<User[]>`
    insert into users (email, name, kind, role, client_id)
    values (${u.email.toLowerCase()}, ${u.name}, ${u.kind}, ${u.role}, ${u.clientId})
    returning ${cols(sql)}`;
  return row;
}

// Each change below that affects access bumps session_epoch, which signs that person out everywhere.
export async function setPassword(id: number, password: string) {
  await db()`update users set password_hash = ${await hashPassword(password)}, session_epoch = session_epoch + 1 where id = ${id}`;
}
export async function setRole(id: number, role: UserRole) {
  await db()`update users set role = ${role}, session_epoch = session_epoch + 1 where id = ${id} and role <> ${role}`;
}
export async function setActive(id: number, active: boolean) {
  await db()`update users set active = ${active}, session_epoch = session_epoch + 1 where id = ${id}`;
}
/** Deletes someone who was invited but never set a password. Returns false if they had already accepted. */
export async function cancelInvite(id: number): Promise<boolean> {
  const rows = await db()`delete from users where id = ${id} and password_hash is null returning id`;
  return rows.length === 1;
}
export async function renameUser(id: number, name: string) {
  await db()`update users set name = ${name} where id = ${id}`;
}
export async function countActiveAdmins(): Promise<number> {
  const [{ n }] = await db()`select count(*)::int as n from users where role = 'admin' and active`;
  return n;
}

// ---- One-time links (invite / password reset) ----

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const TOKEN_DAYS = { invite: 7, reset: 1 } as const;

/** Creates a fresh link for this user, replacing any unused ones. Returns the raw token (only ever shown once). */
export async function issueToken(userId: number, purpose: 'invite' | 'reset'): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const sql = db();
  await sql`delete from password_tokens where user_id = ${userId} and used_at is null`;
  await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
            values (${hashToken(token)}, ${userId}, ${purpose}, now() + make_interval(days => ${TOKEN_DAYS[purpose]}))`;
  return token;
}

/** The user a still-valid link belongs to, without using it up. */
export async function peekToken(token: string): Promise<{ user: User; purpose: 'invite' | 'reset' } | null> {
  if (!/^[\w-]{20,100}$/.test(token)) return null;
  const [row] = await db()`select user_id, purpose from password_tokens
                           where token_hash = ${hashToken(token)} and used_at is null and expires_at > now()`;
  if (!row) return null;
  const user = await getUser(row.user_id);
  return user && user.active ? { user, purpose: row.purpose } : null;
}

/** Uses up the link and sets the password in one go. Returns the user, or null if the link is no good. */
export async function redeemToken(token: string, password: string): Promise<User | null> {
  if (!/^[\w-]{20,100}$/.test(token)) return null;
  const sql = db();
  const [row] = await sql`update password_tokens set used_at = now()
                          where token_hash = ${hashToken(token)} and used_at is null and expires_at > now()
                          returning user_id`;
  if (!row) return null;
  await setPassword(row.user_id, password);
  const user = await getUser(row.user_id);
  return user && user.active ? user : null;
}
