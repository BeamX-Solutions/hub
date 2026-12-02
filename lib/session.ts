// Signed, expiring session cookie. Web Crypto only, so it runs in middleware as well as on the server.
// Middleware can only check the signature; lib/auth.ts also checks the account in the database.
//
// Token: kind.userId.epoch.expires.signature
//   kind is "staff" or "client" and lets middleware send people to the right side of the app.
//   epoch must match the user's session_epoch, so bumping it signs that person out everywhere.

export const SESSION_COOKIE = 'hub_session';
export const SESSION_HOURS = 24 * 7;

export type Kind = 'staff' | 'client';
export type Token = { kind: Kind; uid: number; epoch: number; expires: number };

const enc = new TextEncoder();
const secret = () => process.env.SESSION_SECRET ?? '';

/** Hub refuses to sign anyone in until a long SESSION_SECRET is set. */
export const sessionConfigured = () => secret().length >= 32;

async function sign(value: string, context = 'hub-session'): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(`${context}\n${secret()}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Compares two strings without leaking where they differ through timing. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function createSession(t: Omit<Token, 'expires'>): Promise<string> {
  if (!sessionConfigured()) throw new Error('SESSION_SECRET is not set (needs at least 32 characters).');
  const payload = `${t.kind}.${t.uid}.${t.epoch}.${Date.now() + SESSION_HOURS * 3600_000}`;
  return `${payload}.${await sign(payload)}`;
}

/** Checks the signature and expiry only. Returns the token's contents, or null. */
export async function readSession(token: string | undefined): Promise<Token | null> {
  if (!token || !sessionConfigured()) return null;
  const parts = token.split('.');
  if (parts.length !== 5) return null;
  const [kind, uid, epoch, expires, sig] = parts;
  if ((kind !== 'staff' && kind !== 'client') || !/^\d+$/.test(uid) || !/^\d+$/.test(epoch)) return null;
  if (!(Number(expires) > Date.now())) return null;
  if (!safeEqual(sig, await sign(parts.slice(0, 4).join('.')))) return null;
  return { kind, uid: Number(uid), epoch: Number(epoch), expires: Number(expires) };
}

// ---- Half-finished sign-in: password checked, 2FA code still needed ----
// Token: userId.epoch.expires.signature, signed with a different context so it can never pass as a session.

export const PENDING_COOKIE = 'hub_pending';
export const PENDING_MINUTES = 10;
export type PendingToken = { uid: number; epoch: number };

export async function createPending(t: PendingToken): Promise<string> {
  if (!sessionConfigured()) throw new Error('SESSION_SECRET is not set (needs at least 32 characters).');
  const payload = `${t.uid}.${t.epoch}.${Date.now() + PENDING_MINUTES * 60_000}`;
  return `${payload}.${await sign(payload, 'hub-pending')}`;
}

export async function readPending(token: string | undefined): Promise<PendingToken | null> {
  if (!token || !sessionConfigured()) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || !parts.slice(0, 3).every((p) => /^\d+$/.test(p))) return null;
  if (!(Number(parts[2]) > Date.now())) return null;
  if (!safeEqual(parts[3], await sign(parts.slice(0, 3).join('.'), 'hub-pending'))) return null;
  return { uid: Number(parts[0]), epoch: Number(parts[1]) };
}

/** Home page for each side of the app. */
export const homeFor = (kind: Kind) => (kind === 'staff' ? '/team' : '/portal');

/** Only allow returning to a page on the person's own side of the app after login. */
export function safeNext(next: unknown, kind: Kind): string {
  const home = homeFor(kind);
  if (typeof next !== 'string' || !/^\/[\w\-/]*(\?[\w=&%-]*)?$/.test(next)) return home;
  return next === home || next.startsWith(`${home}/`) || next.startsWith(`${home}?`) ? next : home;
}

// ---- Staff previewing the portal as a client sees it ("View as client") ----
// Token: staffUserId.clientId.expires.signature, in its own signing context. Only valid alongside a staff session for
// the same user, and read-only: the portal's server actions require a real client session (requireClient).

export const VIEW_AS_COOKIE = 'hub_view_as';
export const VIEW_AS_HOURS = 2;
export type ViewAsToken = { uid: number; clientId: number };

export async function createViewAs(t: ViewAsToken): Promise<string> {
  if (!sessionConfigured()) throw new Error('SESSION_SECRET is not set (needs at least 32 characters).');
  const payload = `${t.uid}.${t.clientId}.${Date.now() + VIEW_AS_HOURS * 3600_000}`;
  return `${payload}.${await sign(payload, 'hub-view-as')}`;
}

export async function readViewAs(token: string | undefined): Promise<ViewAsToken | null> {
  if (!token || !sessionConfigured()) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || !parts.slice(0, 3).every((p) => /^\d+$/.test(p))) return null;
  if (!(Number(parts[2]) > Date.now())) return null;
  if (!safeEqual(parts[3], await sign(parts.slice(0, 3).join('.'), 'hub-view-as'))) return null;
  return { uid: Number(parts[0]), clientId: Number(parts[1]) };
}
