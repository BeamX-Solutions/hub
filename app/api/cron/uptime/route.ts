import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/session';
import { syncDueCalendars } from '@/lib/calendar-sync';
import { runChecks } from '@/lib/uptime';

// Uptime checks. Vercel Hobby only runs its own cron daily, so cron-job.org calls this every 5 minutes with the
// header "Authorization: Bearer <CRON_SECRET>" (the same secret as the daily renewals job). Without CRON_SECRET
// set, it refuses every call. It also re-reads team members' own calendars (lib/calendar-sync.ts) every 15 minutes.
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  const auth = req.headers.get('authorization') ?? '';
  if (secret.length < 16 || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  }
  try {
    const checks = await runChecks();
    // A calendar that can't be read must not fail the uptime run.
    const calendars = await syncDueCalendars().catch((e) => { console.error('calendar sync failed', e); return null; });
    return NextResponse.json({ ok: true, ...checks, calendars });
  } catch (e) {
    console.error('uptime checks failed', e);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
