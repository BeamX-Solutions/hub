'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { endSession, finishTwoFactor, getPendingUser, getSession, signInAfterPassword, startSession } from '@/lib/auth';
import { sendMail } from '@/lib/email';
import { fail, success, type FormState } from '@/lib/forms';
import { safeNext, sessionConfigured } from '@/lib/session';
import { LOCK_MINUTES, checkSecondFactor, codeFromForm, confirmTotpSetup } from '@/lib/twofactor';
import {
  MIN_PASSWORD, TOKEN_DAYS, findLogin, getUser, getUserByEmail, issueToken, redeemToken, setPassword,
} from '@/lib/users';
import { siteUrl } from '@/lib/config';
import { clearAttempts, clientIp, isLimited, recordAttempt } from '@/lib/ratelimit';

const slow = () => new Promise((r) => setTimeout(r, 700)); // slows down password guessing

// Password guessing: per account and per network, counted over 15 minutes. Locked attempts don't check the
// password at all, so a locked account can't be used to test guesses.
const LOGIN_WINDOW = 15;
const loginLimits = (email: string, ip: string) => [
  { key: `login:${email.toLowerCase()}`, max: 8 },
  { key: `login-ip:${ip}`, max: 40 },
];
const LOCKED = `Too many sign-in attempts. Wait ${LOGIN_WINDOW} minutes and try again, or reset your password.`;

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  if (!sessionConfigured()) return fail('Hub is not configured yet: SESSION_SECRET is missing.');
  const email = String(form.get('email') ?? '').trim().slice(0, 200);
  const password = String(form.get('password') ?? '');
  const limits = loginLimits(email, await clientIp());
  if (await isLimited(limits, LOGIN_WINDOW)) { await slow(); return fail(LOCKED); }
  const user = email && password ? await findLogin(email, password).catch((e) => { console.error('login failed', e); return null; }) : null;
  if (!user) {
    if (email) await recordAttempt(limits.map((l) => l.key));
    await slow();
    return fail('That email and password do not match. Please try again.');
  }
  await clearAttempts(limits[0].key);
  redirect(await signInAfterPassword(user, form.get('next')));
}

export async function logout() {
  await endSession();
  redirect('/login');
}

const password = z.string().min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`).max(200, 'That password is too long.');

export async function setPasswordFromLink(_prev: FormState, form: FormData): Promise<FormState> {
  const p = password.safeParse(form.get('password'));
  if (!p.success) return fail(p.error.issues[0].message);
  if (p.data !== form.get('confirm')) return fail('The two passwords do not match.');
  const user = await redeemToken(String(form.get('token') ?? ''), p.data);
  if (!user) return fail('This link has expired or has already been used. Ask for a new one.');
  redirect(await signInAfterPassword(user, null));
}

export async function requestReset(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get('email') ?? '').trim();
  if (!z.email().safeParse(email).success) return fail('Enter the email address you sign in with.');
  // Stops the form being used to flood someone's inbox: 3 emails per address and 10 per network each hour.
  const ip = await clientIp();
  const limits = [{ key: `reset:${email.toLowerCase()}`, max: 3 }, { key: `reset-ip:${ip}`, max: 10 }];
  if (await isLimited(limits, 60)) return fail('Too many reset requests. Check your inbox (and spam) for the last link, or try again in an hour.');
  await recordAttempt(limits.map((l) => l.key));
  const user = await getUserByEmail(email).catch(() => null);
  if (user && user.active) {
    const token = await issueToken(user.id, user.has_password ? 'reset' : 'invite');
    await sendMail({
      to: user.email,
      subject: 'Reset your Hub password',
      heading: `Hi ${user.name.split(' ')[0]},`,
      lines: [
        'Someone (hopefully you) asked to reset your Hub password.',
        `This link works once and expires in ${TOKEN_DAYS.reset * 24} hours. If you did not ask for it, you can ignore this email.`,
      ],
      action: { label: 'Choose a new password', path: `/set-password?token=${token}` },
    });
    if (!process.env.RESEND_API_KEY) console.info(`[reset link] ${siteUrl}/set-password?token=${token}`);
  } else {
    await slow();
  }
  // Same answer either way, so this form cannot be used to find out who has an account.
  return success('If that email has a Hub account, a reset link is on its way. Check your inbox.');
}

export async function changeOwnPassword(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await getSession();
  if (!me) return fail('Please sign in again.');
  const limit = [{ key: `change-password:${me.id}`, max: 8 }];
  if (await isLimited(limit, LOGIN_WINDOW)) return fail(`Too many wrong attempts. Wait ${LOGIN_WINDOW} minutes and try again.`);
  const check = await findLogin(me.email, String(form.get('current') ?? ''));
  if (!check) { await recordAttempt([limit[0].key]); await slow(); return fail('Your current password is not right.'); }
  const p = password.safeParse(form.get('password'));
  if (!p.success) return fail(p.error.issues[0].message);
  if (p.data !== form.get('confirm')) return fail('The two new passwords do not match.');
  await setPassword(me.id, p.data);
  const fresh = await getUser(me.id);
  if (fresh) await startSession(fresh); // stay signed in here; other devices are signed out
  return success('Password changed. Any other devices you were signed in on have been signed out.');
}

// ---- Two-step sign-in (staff). These rely on the short-lived pending cookie set after the password step. ----

export async function verifyTwoFactor(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await getPendingUser();
  if (!user || !user.totp_enabled) return fail('That took too long. Please sign in again.');
  const result = await checkSecondFactor(user.id, codeFromForm(form));
  if (result === 'locked') return fail(`Too many wrong codes. Try again in ${LOCK_MINUTES} minutes, or ask an admin to reset your two-step sign-in.`);
  if (result === 'wrong') { await slow(); return fail('That code is not right. Check your app and try again.'); }
  await finishTwoFactor(user);
  redirect(safeNext(form.get('next'), 'staff'));
}

export async function confirmTwoFactorSetup(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await getPendingUser();
  if (!user) return fail('That took too long. Please sign in again.');
  if (user.totp_enabled) redirect('/two-factor');
  if (!(await confirmTotpSetup(user.id, codeFromForm(form)))) {
    await slow();
    return fail('That code is not right. Make sure you scanned the code above, then enter the 6 digits your app shows now.');
  }
  const fresh = await getUser(user.id);
  if (!fresh) return fail('Please sign in again.');
  await finishTwoFactor(fresh);
  redirect('/account?twofactor=new');
}
