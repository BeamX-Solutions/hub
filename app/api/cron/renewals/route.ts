import { NextResponse } from 'next/server';
import { safeEqual } from '@/lib/session';
import { syncDueCalendars } from '@/lib/calendar-sync';
import { createDueInvoices } from '@/lib/plans';
import { createDueTasks } from '@/lib/recurring';
import { remindAboutReports, sendDueReminders } from '@/lib/renewals';
import { remindAboutWeeklyReports } from '@/lib/weekly';

// Daily jobs: renewal reminders, the monthly reports email (on the 1st), recurring tasks, plan invoices and the Monday weekly-report reminder. Vercel Cron calls this (vercel.json) with "Authorization: Bearer <CRON_SECRET>".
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
    const recurring = await createDueTasks();
    const plans = await createDueInvoices();
    const weeklyReminders = await remindAboutWeeklyReports();
    // Normally the 5-minute uptime ping keeps people's own calendars fresh; this is the fallback if it stops.
    const calendars = await syncDueCalendars().catch((e) => { console.error('calendar sync failed', e); return null; });
    return NextResponse.json({ ok: true, ...result, calendars, reportsReminder, recurringTasks: recurring.created.length, planInvoices: plans.created.length, weeklyReminders });
  } catch (e) {
    console.error('renewal reminders failed', e);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
