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

/** Short pill text and colour for each category (vault list). */
export const categoryShort: Record<Category, string> = {
  hosting: 'Hosting', domain: 'Domain', cms: 'CMS', email: 'Email', database: 'Database',
  analytics: 'Analytics', social: 'Social', payment: 'Payments', other: 'Other',
};
export const categoryTone: Record<Category, string> = {
  hosting: 'violet', domain: 'grey', cms: 'amber', email: 'blue', database: 'violet',
  analytics: 'blue', social: 'orange', payment: 'green', other: 'grey',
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
  last_revealed_by: string | null;
  last_revealed_at: Date | null;
  everyone: boolean;            // shared with the whole team; false = admins and the people in credential_access
  access_count: number;         // how many people are ticked (when not everyone)
};

/** Who is looking. Admins see every login; other staff see those shared with everyone or with them. */
export type Viewer = { id: number; isAdmin: boolean };

/** SQL condition: the viewer may see login `c`. Every read of a login goes through it. */
export const canSee = (sql: ReturnType<typeof db>, v: Viewer, alias = 'c') => v.isAdmin ? sql`true`
  : sql`(${sql(alias)}.everyone or exists (select 1 from credential_access a where a.credential_id = ${sql(alias)}.id and a.user_id = ${v.id}))`;

const cols = (sql: ReturnType<typeof db>) => sql`
  c.id, c.client_id, cl.name as client_name, c.project_id, p.name as project_name, c.label, c.category, c.url, c.username,
  (c.password is not null) as has_password, (c.totp_secret is not null) as has_totp, (c.notes is not null) as has_notes,
  c.updated_at, u.name as updated_by_name, c.archived_at,
  lr.user_name as last_revealed_by, lr.created_at as last_revealed_at,
  c.everyone, (select count(*)::int from credential_access a where a.credential_id = c.id) as access_count`;
const joins = (sql: ReturnType<typeof db>) => sql`
  credentials c
  left join clients cl on cl.id = c.client_id
  left join projects p on p.id = c.project_id
  left join users u on u.id = c.updated_by
  left join lateral (
    select ru.name as user_name, e.created_at from credential_events e left join users ru on ru.id = e.user_id
    where e.credential_id = c.id and e.action in ('reveal_password', 'reveal_notes', 'view_code')
    order by e.created_at desc limit 1
  ) lr on true`;

export async function listCredentials(viewer: Viewer, f: { clientId?: number | null; internal?: boolean; category?: Category | null; q?: string | null; archived?: boolean }): Promise<Credential[]> {
  const sql = db();
  const q = f.q ? `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  return sql<Credential[]>`
    select ${cols(sql)} from ${joins(sql)}
    where (c.archived_at is not null) = ${!!f.archived} and ${canSee(sql, viewer)}
      ${f.clientId ? sql`and c.client_id = ${f.clientId}` : sql``}
      ${f.internal ? sql`and c.client_id is null` : sql``}
      ${f.category ? sql`and c.category = ${f.category}` : sql``}
      ${q ? sql`and (c.label ilike ${q} or c.username ilike ${q} or c.url ilike ${q} or cl.name ilike ${q} or p.name ilike ${q})` : sql``}
    order by cl.name nulls first, lower(c.label)`;
}

/** A login, or null if it doesn't exist or the viewer may not see it. */
export async function getCredential(id: number, viewer: Viewer): Promise<Credential | null> {
  const sql = db();
  const [row] = await sql<Credential[]>`select ${cols(sql)} from ${joins(sql)} where c.id = ${id} and ${canSee(sql, viewer)}`;
  return row ?? null;
}

export async function countCredentials(clientId: number, viewer: Viewer): Promise<number> {
  const sql = db();
  const [{ n }] = await sql`select count(*)::int as n from credentials c where c.client_id = ${clientId} and c.archived_at is null and ${canSee(sql, viewer)}`;
  return n;
}

// ---- Who can see a login (admins choose)

/** The team members ticked for a login (not counting admins, who see everything). */
export async function accessList(id: number): Promise<number[]> {
  return (await db()<{ user_id: number }[]>`select user_id from credential_access where credential_id = ${id}`).map((r) => r.user_id);
}

/** Shares a login with everyone, or only with admins and the given people. Logged in the access log. */
export async function setAccess(id: number, everyone: boolean, userIds: number[], byUserId: number) {
  const sql = db();
  await sql.begin(async (tx) => {
    await tx`update credentials set everyone = ${everyone} where id = ${id}`;
    await tx`delete from credential_access where credential_id = ${id}`;
    if (!everyone && userIds.length) {
      await tx`insert into credential_access ${tx(userIds.map((u) => ({ credential_id: id, user_id: u, granted_by: byUserId })))}`;
    }
  });
  const [row] = await sql`select label from credentials where id = ${id}`;
  if (row) await logEvent(id, byUserId, 'access_changed', row.label);
}

/** Active projects, for the client/project pickers; client_id is null for BeamX's own. */
export async function projectOptions(): Promise<{ id: number; client_id: number | null; name: string }[]> {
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

/** Adds a login. `everyone` false = only admins and the person adding it (an admin can tick more people later). */
export async function createCredential(c: CredentialInput, s: SecretInput, userId: number, everyone = true): Promise<number> {
  const sql = db();
  const [row] = await sql`
    insert into credentials (client_id, project_id, label, category, url, username, password, totp_secret, notes, created_by, updated_by, everyone)
    values (${c.clientId}, ${c.projectId}, ${c.label}, ${c.category}, ${c.url}, ${c.username},
            ${enc(s.password)}, ${enc(s.totpSecret)}, ${enc(s.notes)}, ${userId}, ${userId}, ${everyone})
    returning id`;
  if (!everyone) await sql`insert into credential_access (credential_id, user_id, granted_by) values (${row.id}, ${userId}, ${userId})`;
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
export async function revealSecret(id: number, kind: RevealKind, viewer: Viewer): Promise<{ value: string; secondsLeft?: number } | null> {
  const sql = db();
  const [row] = await sql`select label, password, totp_secret, notes from credentials c where c.id = ${id} and ${canSee(sql, viewer)}`;
  const stored = row && (kind === 'password' ? row.password : kind === 'notes' ? row.notes : row.totp_secret);
  if (!stored) return null;
  const userId = viewer.id;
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
  client_name: string | null;
  user_name: string | null;
  action: 'reveal_password' | 'reveal_notes' | 'view_code' | 'created' | 'updated' | 'archived' | 'restored' | 'deleted' | 'access_changed';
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
  access_changed: 'changed who can see this login',
};

async function logEvent(credentialId: number | null, userId: number, action: VaultEvent['action'], label: string) {
  await db()`insert into credential_events (credential_id, user_id, action, label) values (${credentialId}, ${userId}, ${action}, ${label})`;
}

/** The access log. Staff who aren't admins only see entries for logins they can see (not deleted ones). */
export async function listEvents(viewer: Viewer, f: { credentialId?: number; clientId?: number | null; internal?: boolean; revealsOnly?: boolean; limit?: number }): Promise<VaultEvent[]> {
  const sql = db();
  return sql<VaultEvent[]>`
    select e.id, e.credential_id, cl.name as client_name, u.name as user_name, e.action, e.label, e.created_at
    from credential_events e
    left join users u on u.id = e.user_id
    left join credentials c on c.id = e.credential_id
    left join clients cl on cl.id = c.client_id
    where ${viewer.isAdmin ? sql`true` : sql`c.id is not null and ${canSee(sql, viewer)}`}
      ${f.credentialId ? sql`and e.credential_id = ${f.credentialId}` : sql``}
      ${f.clientId ? sql`and c.client_id = ${f.clientId}` : sql``}
      ${f.internal ? sql`and e.credential_id is not null and c.client_id is null` : sql``}
      ${f.revealsOnly ? sql`and e.action in ('reveal_password', 'reveal_notes', 'view_code')` : sql``}
    order by e.created_at desc limit ${f.limit ?? 100}`;
}
