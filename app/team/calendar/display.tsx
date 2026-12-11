import Link from 'next/link';
import type { CalendarEvent } from '@/lib/calendar';
import { eventTime } from '@/lib/events';
import { kindLabel } from '@/lib/renewals';

// How calendar entries look, shared by the month grid, the week grid and the list.
// 'outside' entries come from someone's own Google/Zoho calendar: read-only, no page in Hub. Status 'mine' = the
// viewer's own (with titles); 'busy' = a teammate's busy times (title = their name, detail = the times).

export const mine = (e: CalendarEvent) => e.kind === 'outside' && e.status === 'mine';
export const href = (e: CalendarEvent) => (e.kind === 'event' ? `/team/calendar/events/${e.id}` : e.kind === 'task' ? `/team/tasks/${e.id}` : e.kind === 'renewal' ? `/team/renewals/${e.id}` : `/team/invoices/${e.id}`);
export const label = (e: CalendarEvent) =>
  e.kind === 'outside' ? (mine(e) ? (e.start_time ? `${e.start_time} ${e.title}` : e.title) : `${e.title} busy ${e.detail}`)
  : e.kind === 'event' ? (e.start_time ? `${e.start_time} ${e.title}` : e.title)
  : e.kind === 'renewal' ? `${e.title} (${kindLabel[e.detail as keyof typeof kindLabel]?.toLowerCase() ?? 'renewal'})`
  : e.kind === 'invoice' ? `${e.title} due · ${e.client_name}` : e.title;
export const sub = (e: CalendarEvent) =>
  e.kind === 'outside' ? (mine(e) ? [eventTime(e), e.detail, `from your ${e.client_name ?? 'own'} calendar`].filter(Boolean).join(' · ') : 'from their own calendar')
  : e.kind === 'event' ? [e.start_time ? eventTime(e) : 'All day', e.client_name, e.people ?? 'Whole team', e.detail].filter(Boolean).join(' · ')
  : e.kind === 'task' ? [e.client_name ?? 'Internal', e.detail ?? 'Unassigned'].join(' · ')
  : e.kind === 'invoice' ? e.detail : e.client_name ?? 'BeamX';
export const cls = (e: CalendarEvent) =>
  `cal-ev cal-ev--${e.kind}${e.kind === 'outside' && !mine(e) ? ' cal-ev--busy' : ''}${e.kind === 'task' ? ` cal-ev--${e.status}` : ''}${e.late ? ' cal-ev--late' : ''}`;
export const key = (e: CalendarEvent) => `${e.kind}-${e.status}-${e.id}-${e.day}-${e.start_time ?? ''}`;

/** One entry as a chip: a link to its page, or plain text for entries from someone's own calendar. */
export function Event({ e, className = '', style }: { e: CalendarEvent; className?: string; style?: React.CSSProperties }) {
  const inner = (
    <>
      <span className="cal-ev__dot" aria-hidden />
      <span className="cal-ev__text">{label(e)}</span>
    </>
  );
  const props = { className: `${cls(e)} ${className}`.trim(), title: `${label(e)} · ${sub(e) ?? ''}`, style };
  return e.kind === 'outside' ? <span {...props}>{inner}</span> : <Link href={href(e)} {...props}>{inner}</Link>;
}
