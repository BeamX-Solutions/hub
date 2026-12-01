import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Time-based one-time codes (RFC 6238): 6 digits, 30-second steps, HMAC-SHA1.
// These are the defaults every authenticator app (Google Authenticator, 1Password, Authy...) expects.

const STEP = 30;
const DIGITS = 6;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('Invalid base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** A new random secret, base32 encoded (160 bits, as RFC 4226 recommends). */
export const newTotpSecret = () => base32Encode(randomBytes(20));

const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP);

function codeAt(secret: Buffer, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', secret).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Checks a code against the current step and one step either side (allows for clock drift).
 * Returns the matching step so the caller can refuse to accept it (or an earlier one) again.
 */
export function verifyTotp(secretB32: string, code: string, now = Date.now()): number | null {
  const c = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const secret = base32Decode(secretB32);
  const step = currentStep(now);
  for (const s of [step - 1, step, step + 1]) {
    if (timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(c))) return s;
  }
  return null;
}

/** The code an authenticator app would show right now, and how many seconds it has left. */
export function currentTotp(secretB32: string, now = Date.now()): { code: string; secondsLeft: number } {
  return { code: codeAt(base32Decode(secretB32), currentStep(now)), secondsLeft: STEP - (Math.floor(now / 1000) % STEP) };
}

/**
 * Accepts a setup key as people paste it: a base32 key (spaces allowed) or a whole otpauth:// link.
 * Returns the cleaned base32 key, or null if it isn't one.
 */
export function parseTotpKey(input: string): string | null {
  let s = input.trim();
  if (/^otpauth:\/\//i.test(s)) {
    try { s = new URL(s).searchParams.get('secret') ?? ''; } catch { return null; }
  }
  s = s.toUpperCase().replace(/[\s=-]/g, '');
  if (s.length < 16 || s.length > 128 || !/^[A-Z2-7]+$/.test(s)) return null;
  try { base32Decode(s); } catch { return null; }
  return s;
}

/** The link an authenticator app reads from the QR code. */
export function otpauthUrl(secretB32: string, account: string, issuer = 'BeamX Hub'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
}
