import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from './db';
import type { UserRole } from './labels';
import {
  PENDING_COOKIE, PENDING_MINUTES, SESSION_COOKIE, SESSION_HOURS, VIEW_AS_COOKIE, VIEW_AS_HOURS, createPending, createSession,
  createViewAs, readPending, readSession, readViewAs, safeNext, type Kind,
} from './session';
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
  /** Set when a staff member is looking at the portal with "View as client". Read-only: see clientPage. */
  preview?: { clientStatus: string };
};

/**
 * The signed-in person, or null. Unlike the middleware check, this also confirms the account
 * still exists, is active, and has not been signed out (password change, role change, pause).
 */
export async function getSession(): Promise<Session | null> {
  const t = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!t) return null;
  // A database error is thrown, not treated as signed out: otherwise an outage looks like being logged out.
  const u = await getUser(t.uid);
  if (!u || !u.active || u.session_epoch !== t.epoch || u.kind !== t.kind) return null;
  // Staff must have two-step sign-in. Without it there is no session; signing in leads to setup.
  if (u.kind === 'staff' && !u.totp_enabled) return null;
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
  if (s.kind === 'staff') {
    const p = await previewSession(s);
    if (p) return p;
    redirect('/team');
  }
  if (s.kind !== 'client' || s.clientId == null) redirect('/team');
  return s as Session & { clientId: number };
}

/**
 * "View as client": a staff member sees the portal for one client, as a client admin there would. Pages get a
 * client-shaped session marked `preview`; server actions do not (requireClient still demands a real client), so
 * nothing can be changed or sent from a preview. The portal shell also switches its forms off.
 */
async function previewSession(s: Session): Promise<(Session & { clientId: number }) | null> {
  const t = await readViewAs((await cookies()).get(VIEW_AS_COOKIE)?.value);
  if (!t || t.uid !== s.id) return null;
  const [c] = await db()`select id, name, status from clients where id = ${t.clientId}`;
  if (!c) return null;
  return { ...s, kind: 'client', role: 'client_admin', clientId: c.id, clientName: c.name, isAdmin: false, preview: { clientStatus: c.status } };
}

/** For portal routes (not pages): the client whose data may be shown, for a client or a staff preview. */
export async function portalClientId(): Promise<number | null> {
  const s = await getSession();
  if (!s) return null;
  if (s.kind === 'client') return s.clientId;
  return (await previewSession(s))?.clientId ?? null;
}

/** Starts "View as client" on this browser. Server actions only, after requireStaff. */
export async function startPreview(staffId: number, clientId: number) {
  (await cookies()).set(VIEW_AS_COOKIE, await createViewAs({ uid: staffId, clientId }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: VIEW_AS_HOURS * 3600,
  });
}

export async function endPreview() {
  (await cookies()).delete({ name: VIEW_AS_COOKIE, path: '/' });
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

/**
 * After a correct password (login or set-password link). Clients are signed in straight away;
 * staff get a short "pending" cookie and go on to the 2FA step, or to 2FA setup if they have none yet.
 * Returns where to send them. Server actions only.
 */
export async function signInAfterPassword(u: User, next: unknown): Promise<string> {
  if (u.kind === 'client') {
    await startSession(u);
    return safeNext(next, u.kind);
  }
  (await cookies()).set(PENDING_COOKIE, await createPending({ uid: u.id, epoch: u.session_epoch }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: PENDING_MINUTES * 60,
  });
  const n = typeof next === 'string' && next ? `?next=${encodeURIComponent(next)}` : '';
  return `${u.totp_enabled ? '/two-factor' : '/two-factor/setup'}${n}`;
}

/** The staff member half-way through signing in (password done, 2FA code still to come), or null. */
export async function getPendingUser(): Promise<User | null> {
  const t = await readPending((await cookies()).get(PENDING_COOKIE)?.value);
  if (!t) return null;
  const u = await getUser(t.uid).catch(() => null);
  return u && u.active && u.kind === 'staff' && u.session_epoch === t.epoch ? u : null;
}

/** Second step done: swap the pending cookie for a real session. */
export async function finishTwoFactor(u: User) {
  await startSession(u);
  (await cookies()).delete({ name: PENDING_COOKIE, path: '/' });
}

/** Signs this user in on this browser. Staff must have passed 2FA first. Server actions only. */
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
  const jar = await cookies();
  jar.delete({ name: SESSION_COOKIE, path: '/' });
  jar.delete({ name: PENDING_COOKIE, path: '/' });
  jar.delete({ name: VIEW_AS_COOKIE, path: '/' });
}
