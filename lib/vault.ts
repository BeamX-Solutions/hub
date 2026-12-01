import 'server-only';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { currentTotp } from './totp';

// The credentials vault: logins BeamX keeps for clients and for itself. Team only.
// Not server actions: callers check the session first (app/team/vault/actions.ts, the vault pages).
// Secrets (password, 2FA key, notes) are stored encrypted and never returned by the list/get functions;
// revealSecret() decrypts one, after recording who asked.

export const CATEGORIES = ['hosting', 'domain', 'cms', 'email', 'database', 'analytics', 'social', 'payment', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
export const categoryLabel: Record<Category, string> = {
  hosting: 'Hosting',
  domain: 'Domain',
  cms: 'Website admin',
  email: 'Email',
  database: 'Database',
  analytics: 'Analytics',
  social: 'Social media',
  payment: 'Payments',
  other: 'Other',
};

export type Credential = {
  id: number;
  client_id: number | null;
  client_name: string | null;
  project_id: number | null;
  project_name: string | null;
  label: string;
  category: Category;
  url: string | null;
  username: string | null;
  has_password: boolean;
  has_totp: boolean;
  has_notes: boolean;
  updated_at: Date;
  updated_by_name: string | null;
  archived_at: Date | null;
};

const cols = (sql: ReturnType<typeof db>) => sql`
  c.id, c.client_id, cl.name as client_name, c.project_id, p.name as project_name, c.label, c.category, c.url, c.username,
  (c.password is not null) as has_password, (c.totp_secret is not null) as has_totp, (c.notes is not null) as has_notes,
  c.updated_at, u.name as updated_by_name, c.archived_at`;
const joins = (sql: ReturnType<typeof db>) => sql`
  credentials c
  left join clients cl on cl.id = c.client_id
  left join projects p on p.id = c.project_id
  left join users u on u.id = c.updated_by`;

export async function listCredentials(f: { clientId?: number | null; internal?: boolean; category?: Category | null; q?: string | null; archived?: boolean }): Promise<Credential[]> {
  const sql = db();
  const q = f.q ? `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  return sql<Credential[]>`
    select ${cols(sql)} from ${joins(sql)}
    where (c.archived_at is not null) = ${!!f.archived}
      ${f.clientId ? sql`and c.client_id = ${f.clientId}` : sql``}
      ${f.internal ? sql`and c.client_id is null` : sql``}
      ${f.category ? sql`and c.category = ${f.category}` : sql``}
      ${q ? sql`and (c.label ilike ${q} or c.username ilike ${q} or c.url ilike ${q} or cl.name ilike ${q} or p.name ilike ${q})` : sql``}
    order by cl.name nulls first, lower(c.label)`;
}

export async function getCredential(id: number): Promise<Credential | null> {
  const sql = db();
  const [row] = await sql<Credential[]>`select ${cols(sql)} from ${joins(sql)} where c.id = ${id}`;
  return row ?? null;
}

export async function countCredentials(clientId: number): Promise<number> {
  const [{ n }] = await db()`select count(*)::int as n from credentials where client_id = ${clientId} and archived_at is null`;
  return n;
}

/** Every client's projects, for the client/project pickers. */
export async function projectOptions(): Promise<{ id: number; client_id: number; name: string }[]> {
  return db()`select id, client_id, name from projects where status = 'active' order by lower(name)`;
}

export type CredentialInput = {
  clientId: number | null;
  projectId: number | null;
  label: string;
  category: Category;
  url: string | null;
  username: string | null;
};
/** For secrets: undefined = keep what's stored, null = remove it, a string = replace it. */
export type SecretInput = { password?: string | null; totpSecret?: string | null; notes?: string | null };

const enc = (v: string | null | undefined) => (v == null ? null : encrypt(v));

export async function createCredential(c: CredentialInput, s: SecretInput, userId: number): Promise<number> {
  const sql = db();
  const [row] = await sql`
    insert into credentials (client_id, project_id, label, category, url, username, password, totp_secret, notes, created_by, updated_by)
    values (${c.clientId}, ${c.projectId}, ${c.label}, ${c.category}, ${c.url}, ${c.username},
            ${enc(s.password)}, ${enc(s.totpSecret)}, ${enc(s.notes)}, ${userId}, ${userId})
    returning id`;
  await logEvent(row.id, userId, 'created', c.label);
  return row.id;
}

export async function updateCredential(id: number, c: CredentialInput, s: SecretInput, userId: number) {
  const sql = db();
  await sql`
    update credentials set
      client_id = ${c.clientId}, project_id = ${c.projectId}, label = ${c.label}, category = ${c.category},
      url = ${c.url}, username = ${c.username},
      ${s.password === undefined ? sql`` : sql`password = ${enc(s.password)},`}
      ${s.totpSecret === undefined ? sql`` : sql`totp_secret = ${enc(s.totpSecret)},`}
      ${s.notes === undefined ? sql`` : sql`notes = ${enc(s.notes)},`}
      updated_by = ${userId}, updated_at = now()
    where id = ${id}`;
  await logEvent(id, userId, 'updated', c.label);
}

export async function setArchived(id: number, archived: boolean, userId: number) {
  const [row] = await db()`update credentials set archived_at = ${archived ? new Date() : null}, updated_by = ${userId}, updated_at = now()
                           where id = ${id} returning label`;
  if (row) await logEvent(id, userId, archived ? 'archived' : 'restored', row.label);
}

export async function deleteCredential(id: number, userId: number) {
  const [row] = await db()`delete from credentials where id = ${id} returning label`;
  if (row) await logEvent(null, userId, 'deleted', row.label);
}

export type RevealKind = 'password' | 'notes' | 'code';

/**
 * Decrypts one secret for one person. The event is written first, so nothing is revealed unlogged.
 * Returns null if the login has no such secret.
 */
export async function revealSecret(id: number, kind: RevealKind, userId: number): Promise<{ value: string; secondsLeft?: number } | null> {
  const [row] = await db()`select label, password, totp_secret, notes from credentials where id = ${id}`;
  const stored = row && (kind === 'password' ? row.password : kind === 'notes' ? row.notes : row.totp_secret);
  if (!stored) return null;
  await logEvent(id, userId, kind === 'password' ? 'reveal_password' : kind === 'notes' ? 'reveal_notes' : 'view_code', row.label);
  const plain = decrypt(stored);
  if (kind !== 'code') return { value: plain };
  const { code, secondsLeft } = currentTotp(plain);
  return { value: code, secondsLeft };
}

// ---- Access log ----

export type VaultEvent = {
  id: number;
  credential_id: number | null;
  user_name: string | null;
  action: 'reveal_password' | 'reveal_notes' | 'view_code' | 'created' | 'updated' | 'archived' | 'restored' | 'deleted';
  label: string;
  created_at: Date;
};

export const eventLabel: Record<VaultEvent['action'], string> = {
  reveal_password: 'revealed the password',
  reveal_notes: 'revealed the notes',
  view_code: 'viewed the 2FA code',
  created: 'added this login',
  updated: 'edited this login',
  archived: 'archived this login',
  restored: 'restored this login',
  deleted: 'deleted this login',
};

async function logEvent(credentialId: number | null, userId: number, action: VaultEvent['action'], label: string) {
  await db()`insert into credential_events (credential_id, user_id, action, label) values (${credentialId}, ${userId}, ${action}, ${label})`;
}

export async function listEvents(f: { credentialId?: number; limit?: number }): Promise<VaultEvent[]> {
  const sql = db();
  return sql<VaultEvent[]>`
    select e.id, e.credential_id, u.name as user_name, e.action, e.label, e.created_at
    from credential_events e left join users u on u.id = e.user_id
    ${f.credentialId ? sql`where e.credential_id = ${f.credentialId}` : sql``}
    order by e.created_at desc limit ${f.limit ?? 100}`;
}
