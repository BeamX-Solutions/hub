import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { todayISO } from '@/lib/format';
import { timeTrackingOn } from '@/lib/settings';
import { listEntries } from '@/lib/time';

// Every time entry in a period as CSV (opens in Excel / Google Sheets). Staff only.
export const dynamic = 'force-dynamic';

const isDay = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
/** Quotes a cell, and stops spreadsheet apps treating text that starts with = + - @ as a formula. */
const cell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: Request) {
  const me = await getSession();
  if (!me || me.kind !== 'staff') return NextResponse.json({ error: 'Unauthorised' }, { status: 401 });
  if (!(await timeTrackingOn())) return NextResponse.json({ error: 'Time tracking is switched off in Settings.' }, { status: 404 });
  const url = new URL(req.url);
  const today = todayISO();
  const from = isDay(url.searchParams.get('from')) ? url.searchParams.get('from')! : `${today.slice(0, 7)}-01`;
  const to = isDay(url.searchParams.get('to')) ? url.searchParams.get('to')! : today;
  const client = url.searchParams.get('client');
  const entries = await listEntries({ from, to, clientId: client && /^\d+$/.test(client) ? Number(client) : null, limit: 20000 });

  const head = ['Date', 'Person', 'Client', 'Project', 'Task', 'Note', 'Hours', 'Minutes', 'Billable', 'Invoiced'];
  const rows = entries.slice().reverse().map((e) => [
    e.worked_on.toISOString().slice(0, 10), e.user_name, e.client_name ?? 'Internal', e.project_name ?? '', e.task_title ?? '',
    e.note ?? '', (e.minutes / 60).toFixed(2), e.minutes, e.billable ? 'Yes' : 'No', e.invoice_id ? 'Yes' : 'No',
  ]);
  const csv = '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="hub-time-${from}-to-${to}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
