import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from './db';
import type { UserRole } from './labels';
import { SESSION_COOKIE, SESSION_HOURS, createSession, readSession, type Kind } from './session';
import { getUser, type User } from './users';

export type Session = {
  id: number;
  name: string;
  email: string;
  kind: Kind;
  role: UserRole;
  clientId: number | null;
  clientName: string | null;
  isAdmin: boolean;
};

/**
 * The signed-in person, or null. Unlike the middleware check, this also confirms the account
 * still exists, is active, and has not been signed out (password change, role change, pause).
 */
export async function getSession(): Promise<Session | null> {
  const t = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!t) return null;
  const u = await getUser(t.uid).catch(() => null);
  if (!u || !u.active || u.session_epoch !== t.epoch || u.kind !== t.kind) return null;
  let clientName: string | null = null;
  if (u.kind === 'client') {
    const [c] = await db()`select name, status from clients where id = ${u.client_id}`;
    if (!c || c.status === 'archived') return null;
    clientName = c.name;
  }
  return {
    id: u.id, name: u.name, email: u.email, kind: u.kind, role: u.role,
    clientId: u.client_id, clientName, isAdmin: u.role === 'admin',
  };
}

// For pages: send people who should not be here to the login page.
export async function staffPage(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.kind !== 'staff') redirect('/portal');
  return s;
}
export async function adminPage(): Promise<Session> {
  const s = await staffPage();
  if (!s.isAdmin) redirect('/team');
  return s;
}
export async function clientPage(): Promise<Session & { clientId: number }> {
  const s = await getSession();
  if (!s) redirect('/login');
  if (s.kind !== 'client' || s.clientId == null) redirect('/team');
  return s as Session & { clientId: number };
}

// For server actions: throw instead of redirecting.
export async function requireStaff(): Promise<Session> {
  const s = await getSession();
  if (!s || s.kind !== 'staff') throw new Error('Unauthorised');
  return s;
}
export async function requireAdmin(): Promise<Session> {
  const s = await requireStaff();
  if (!s.isAdmin) throw new Error('Admins only');
  return s;
}
export async function requireClient(): Promise<Session & { clientId: number }> {
  const s = await getSession();
  if (!s || s.kind !== 'client' || s.clientId == null) throw new Error('Unauthorised');
  return s as Session & { clientId: number };
}

/** Signs this user in on this browser. Server actions only. */
export async function startSession(u: User) {
  const token = await createSession({ kind: u.kind, uid: u.id, epoch: u.session_epoch });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function endSession() {
  (await cookies()).delete({ name: SESSION_COOKIE, path: '/' });
}
