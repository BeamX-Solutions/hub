import 'server-only';
import { createHash, randomInt } from 'node:crypto';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { newTotpSecret, verifyTotp } from './totp';

// Not server actions: callers check who is asking first (lib/auth.ts, app/(auth)/actions.ts, app/account/actions.ts).

export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
export const RECOVERY_CODE_COUNT = 10;

/**
 * The secret to show on the setup screen. Reuses an unconfirmed one so reloading the page
 * does not change the QR code someone may already have scanned.
 */
export async function startTotpSetup(userId: number): Promise<string | null> {
  const sql = db();
  const [u] = await sql`select totp_secret, totp_enabled_at from users where id = ${userId}`;
  if (!u || u.totp_enabled_at) return null;
  if (u.totp_secret) {
    try { return decrypt(u.totp_secret); } catch { /* key changed: start again below */ }
  }
  const secret = newTotpSecret();
  await sql`update users set totp_secret = ${encrypt(secret)} where id = ${userId} and totp_enabled_at is null`;
  return secret;
}

/** Confirms setup with a first code from the app. True if 2FA is now on. */
export async function confirmTotpSetup(userId: number, code: string): Promise<boolean> {
  const sql = db();
  const [u] = await sql`select totp_secret from users where id = ${userId} and totp_enabled_at is null`;
  if (!u?.totp_secret) return false;
  const step = verifyTotp(decrypt(u.totp_secret), code);
  if (step === null) return false;
  const rows = await sql`update users set totp_enabled_at = now(), totp_last_step = ${step}, totp_failures = 0, totp_locked_until = null
                         where id = ${userId} and totp_enabled_at is null returning id`;
  return rows.length === 1;
}

export type CheckResult = 'ok' | 'wrong' | 'locked';

/** Checks a code from the authenticator app, or a recovery code. Counts failures and locks after too many. */
export async function checkSecondFactor(userId: number, input: string): Promise<CheckResult> {
  const sql = db();
  const [u] = await sql`select totp_secret, totp_last_step, (totp_locked_until > now()) as locked
                        from users where id = ${userId} and totp_enabled_at is not null`;
  if (!u?.totp_secret) return 'wrong';
  if (u.locked) return 'locked';

  const code = input.trim();
  let ok = false;
  if (/^\d{3}\s?\d{3}$/.test(code)) {
    const step = verifyTotp(decrypt(u.totp_secret), code);
    // Each code works once: the step must be later than the last one accepted.
    if (step !== null) {
      const rows = await sql`update users set totp_last_step = ${step}
                             where id = ${userId} and (totp_last_step is null or totp_last_step < ${step}) returning id`;
      ok = rows.length === 1;
    }
  } else {
    const rows = await sql`update recovery_codes set used_at = now()
                           where user_id = ${userId} and code_hash = ${hashCode(code)} and used_at is null returning id`;
    ok = rows.length === 1;
  }

  if (ok) {
    await sql`update users set totp_failures = 0, totp_locked_until = null where id = ${userId}`;
    return 'ok';
  }
  const [after] = await sql`
    update users set
      totp_failures = case when totp_failures + 1 >= ${MAX_FAILURES} then 0 else totp_failures + 1 end,
      totp_locked_until = case when totp_failures + 1 >= ${MAX_FAILURES} then now() + make_interval(mins => ${LOCK_MINUTES}) else totp_locked_until end
    where id = ${userId}
    returning (totp_locked_until > now()) as locked`;
  return after?.locked ? 'locked' : 'wrong';
}

// ---- Recovery codes ----

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i
const normalise = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');
const hashCode = (code: string) => createHash('sha256').update(`hub-recovery\n${normalise(code)}`).digest('hex');

function newCode(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Replaces this person's recovery codes. Returns the new ones; they are never shown again. */
export async function newRecoveryCodes(userId: number): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newCode);
  const sql = db();
  // One statement, so it is atomic without a transaction (the local PGlite server hangs on transactions).
  await sql`
    with old as (delete from recovery_codes where user_id = ${userId})
    insert into recovery_codes ${sql(codes.map((c) => ({ user_id: userId, code_hash: hashCode(c) })))}`;
  return codes;
}

/** When 2FA was turned on, and how many unused recovery codes are left. */
export async function twoFactorStatus(userId: number): Promise<{ since: Date | null; codesLeft: number }> {
  const [row] = await db()`
    select totp_enabled_at as since,
           (select count(*)::int from recovery_codes where user_id = ${userId} and used_at is null) as "codesLeft"
    from users where id = ${userId}`;
  return { since: row?.since ?? null, codesLeft: row?.codesLeft ?? 0 };
}

/** Turns 2FA off for someone and signs them out everywhere. Staff will be asked to set it up again. */
export async function resetTwoFactor(userId: number) {
  await db()`
    with old as (delete from recovery_codes where user_id = ${userId})
    update users set totp_secret = null, totp_enabled_at = null, totp_last_step = null, totp_failures = 0,
                     totp_locked_until = null, session_epoch = session_epoch + 1
    where id = ${userId}`;
}

/** The code a person typed: a single "code" field (recovery code, or older forms), or the six boxes d1…d6. */
export function codeFromForm(form: FormData): string {
  const single = String(form.get('code') ?? '').trim();
  if (single) return single;
  return [1, 2, 3, 4, 5, 6].map((i) => String(form.get(`d${i}`) ?? '').trim()).join('');
}
