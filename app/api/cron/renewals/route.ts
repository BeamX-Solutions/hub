import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/session';
import { remindAboutReports, sendDueReminders } from '@/lib/renewals';

// Daily renewal reminders. Vercel Cron calls this (vercel.json) with "Authorization: Bearer <CRON_SECRET>".
// Without CRON_SECRET set, it refuses every call, so nobody else can trigger emails.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  const auth = req.headers.get('authorization') ?? '';
  if (secret.length < 16 || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }
  try {
    const result = await sendDueReminders();
    const reportsReminder = await remindAboutReports();
    return NextResponse.json({ ok: true, ...result, reportsReminder });
  } catch (e) {
    console.error('renewal reminders failed', e);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
