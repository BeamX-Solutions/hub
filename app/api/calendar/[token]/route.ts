import { NextResponse } from 'next/server';
import { calendarEvents, type CalendarEvent } from '@/lib/calendar';
import { siteUrl } from '@/lib/config';
import { feedOwner } from '@/lib/events';
import { todayISO } from '@/lib/format';
import { kindLabel } from '@/lib/renewals';
import { addDays } from '@/lib/time';

// A team member's private calendar feed (iCalendar), for subscribing in Zoho Calendar, Google Calendar or Outlook:
// events they're in (or that are for the whole team), their own open tasks, renewals and unpaid invoices, from 60 days ago to a year ahead. The secret link
// is the only key (calendar apps can't sign in); it stops working when it is replaced, turned off, or the person
// is paused. Titles and client names only: no notes, no amounts beyond what the calendar page shows.
export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Lines over 75 bytes are folded (RFC 5545): continue on the next line after a space.
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const ymd = (d: string) => d.replace(/-/g, '');
// Lagos is UTC+1 all year (no daylight saving), so local times convert to UTC by taking an hour off.
const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const local = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+01:00`);
const path = (e: CalendarEvent) => ({ event: '/team/calendar/events/', task: '/team/tasks/', renewal: '/team/renewals/', invoice: '/team/invoices/', outside: '/team/calendar?' })[e.kind] + e.id; // the feed never has 'outside' entries

function summary(e: CalendarEvent): string {
  const client = e.client_name ? ` · ${e.client_name}` : '';
  if (e.kind === 'task') return `Task due: ${e.title}${client}`;
  if (e.kind === 'renewal') return `Renewal: ${e.title} (${kindLabel[e.detail as keyof typeof kindLabel]?.toLowerCase() ?? 'renewal'})${client}`;
  if (e.kind === 'invoice') return `Invoice due: ${e.title}${client}`;
  return `${e.title}${client}`;
}

function vevent(e: CalendarEvent, stamp: string, host: string): string[] {
  const when = e.kind === 'event' && e.start_time
    // No end time: an hour long.
    ? [`DTSTART:${stampOf(local(e.day, e.start_time))}`,
       `DTEND:${stampOf(e.end_time ? local(e.day, e.end_time) : new Date(local(e.day, e.start_time).getTime() + 3_600_000))}`]
    : [`DTSTART;VALUE=DATE:${ymd(e.day)}`, `DTEND;VALUE=DATE:${ymd(addDays(e.day, 1))}`];
  return [
    'BEGIN:VEVENT',
    `UID:hub-${e.kind}-${e.id}@${host}`,
    `DTSTAMP:${stamp}`,
    ...when,
    `SUMMARY:${esc(summary(e))}`,
    ...(e.kind === 'event' && e.detail ? [`LOCATION:${esc(e.detail)}`] : []),
    `URL:${siteUrl}${path(e)}`,
    `DESCRIPTION:${esc(`Open in Hub: ${siteUrl}${path(e)}`)}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ];
}
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/, '');
  const owner = await feedOwner(token);
  if (!owner) return new NextResponse('Not found', { status: 404 });
  const today = todayISO();
  const from = addDays(today, -60), to = addDays(today, 365);
  // Renewals and invoices for everyone; events they're in (or for the whole team) and their own tasks.
  const [shared, mine] = await Promise.all([
    calendarEvents(from, to, { kinds: ['renewal', 'invoice'] }),
    calendarEvents(from, to, { kinds: ['event', 'task'], userId: owner.id }),
  ]);
  const items = [...shared, ...mine.filter((t) => t.kind !== 'task' || t.status !== 'done')];
  const host = new URL(siteUrl).hostname;
  const stamp = stampOf(new Date());
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BeamX Solutions//Hub//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(`BeamX Hub (${owner.name})`)}`, 'X-WR-TIMEZONE:Africa/Lagos', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    ...items.flatMap((e) => vevent(e, stamp, host)),
    'END:VCALENDAR',
  ];
  return new NextResponse(lines.map(fold).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="beamx-hub.ics"',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
