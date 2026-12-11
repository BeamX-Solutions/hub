import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { calendarEvents, type CalendarEvent, type CalendarKind } from '@/lib/calendar';
import { todayISO } from '@/lib/format';
import { kindLabel } from '@/lib/renewals';
import { addDays, weekStart } from '@/lib/time';
import { eventTime } from '@/lib/events';
import { listCalendarSources } from '@/lib/calendar-sync';

export const metadata = { title: 'Calendar' };

const KINDS: { key: CalendarKind; label: string }[] = [
  { key: 'event', label: 'Events' }, { key: 'outside', label: 'Own calendars' }, { key: 'task', label: 'Task due dates' }, { key: 'renewal', label: 'Renewals' }, { key: 'invoice', label: 'Invoices due' },
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// 'outside' entries come from someone's own Google/Zoho calendar: read-only, no page in Hub. Status 'mine' = the
// viewer's own (with titles); 'busy' = a teammate's busy times for the day (title = their name, detail = the times).
const mine = (e: CalendarEvent) => e.kind === 'outside' && e.status === 'mine';
const href = (e: CalendarEvent) => (e.kind === 'event' ? `/team/calendar/events/${e.id}` : e.kind === 'task' ? `/team/tasks/${e.id}` : e.kind === 'renewal' ? `/team/renewals/${e.id}` : `/team/invoices/${e.id}`);
const label = (e: CalendarEvent) =>
  e.kind === 'outside' ? (mine(e) ? (e.start_time ? `${e.start_time} ${e.title}` : e.title) : `${e.title} busy ${e.detail}`)
  : e.kind === 'event' ? (e.start_time ? `${e.start_time} ${e.title}` : e.title)
  : e.kind === 'renewal' ? `${e.title} (${kindLabel[e.detail as keyof typeof kindLabel]?.toLowerCase() ?? 'renewal'})`
  : e.kind === 'invoice' ? `${e.title} due · ${e.client_name}` : e.title;
const sub = (e: CalendarEvent) =>
  e.kind === 'outside' ? (mine(e) ? [eventTime(e), e.detail, `from your ${e.client_name ?? 'own'} calendar`].filter(Boolean).join(' · ') : 'from their own calendar')
  : e.kind === 'event' ? [e.start_time ? eventTime(e) : 'All day', e.client_name, e.people ?? 'Whole team', e.detail].filter(Boolean).join(' · ')
  : e.kind === 'task' ? [e.client_name ?? 'Internal', e.detail ?? 'Unassigned'].join(' · ')
  : e.kind === 'invoice' ? e.detail : e.client_name ?? 'BeamX';
const cls = (e: CalendarEvent) =>
  `cal-ev cal-ev--${e.kind}${e.kind === 'outside' && !mine(e) ? ' cal-ev--busy' : ''}${e.kind === 'task' ? ` cal-ev--${e.status}` : ''}${e.late ? ' cal-ev--late' : ''}`;

const key = (e: CalendarEvent) => `${e.kind}-${e.status}-${e.id}`;

function Event({ e }: { e: CalendarEvent }) {
  if (e.kind === 'outside') {
    return (
      <span className={cls(e)} title={`${label(e)} · ${sub(e)}`}>
        <span className="cal-ev__dot" aria-hidden />
        <span className="cal-ev__text">{label(e)}</span>
      </span>
    );
  }
  return (
    <Link href={href(e)} className={cls(e)} title={`${label(e)} · ${sub(e) ?? ''}`}>
      <span className="cal-ev__dot" aria-hidden />
      <span className="cal-ev__text">{label(e)}</span>
    </Link>
  );
}

const DID: Record<string, string> = { added: 'Event added.', saved: 'Event saved.', deleted: 'Event deleted.' };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; who?: string; view?: string; show?: string | string[]; did?: string }> }) {
  const me = await staffPage();
  const sp = await searchParams;
  const today = todayISO();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month! : today.slice(0, 7);
  const first = `${month}-01`;
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);
  const prevMonth = addDays(first, -1).slice(0, 7);
  const last = addDays(`${nextMonth}-01`, -1);
  const gridStart = weekStart(first);
  const gridEnd = addDays(weekStart(last), 6);
  // "My calendar": my tasks and my own calendar with titles. "Team calendar": everyone's, teammates' calendars as busy times.
  const view = sp.view === 'mine' || sp.who === 'mine' ? 'mine' : 'team';
  const shown = ([] as string[]).concat(sp.show ?? []).filter((k) => KINDS.some((x) => x.key === k)) as CalendarKind[];
  const kinds = shown.length ? shown : KINDS.map((k) => k.key);

  const [events, sources] = await Promise.all([
    calendarEvents(gridStart, gridEnd, { kinds, userId: view === 'mine' ? me.id : null, viewerId: me.id }),
    listCalendarSources(me.id),
  ]);
  const days: string[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const title = new Date(`${first}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const qs = (m: string) => {
    const p = new URLSearchParams({ month: m, ...(view === 'mine' && { view }) });
    if (shown.length) shown.forEach((k) => p.append('show', k));
    return `/team/calendar?${p}`;
  };
  const monthEvents = events.filter((e) => e.day.startsWith(month));

  return (
    <>
      <PageHead title="Calendar" sub="Events, task due dates, renewals, invoices due and the team's own calendars, on one month.">
        <Link href="/team/calendar/subscribe" className="btn btn--ghost btn--sm">{sources.length ? 'Calendar links' : 'Connect my calendar'}</Link>
        <Link href={`/team/calendar/new${month === today.slice(0, 7) ? '' : `?day=${first}`}`} className="btn btn--sm">Add event</Link>
      </PageHead>
      {sp.did && DID[sp.did] && <p className="notice" role="status" style={{ marginBottom: 16 }}><span>{DID[sp.did]}</span></p>}
      {sources.filter((src) => src.error).map((src) => (
        <p key={src.id} className="notice notice--warn" style={{ marginBottom: 16 }}>
          <span>Hub couldn&apos;t read your {src.name} calendar lately: {src.error} <Link href="/team/calendar/subscribe#own">Check the link</Link></span>
        </p>
      ))}

      <nav className="tabs" aria-label="Whose calendar">
        <Link href={`/team/calendar?month=${month}`} className="tab" aria-current={view === 'team' ? 'page' : undefined}>Team calendar</Link>
        <Link href={`/team/calendar?month=${month}&view=mine`} className="tab" aria-current={view === 'mine' ? 'page' : undefined}>My calendar</Link>
      </nav>

      <div className="cal-bar">
        <div className="row">
          <Link href={qs(prevMonth)} className="btn btn--ghost btn--sm" aria-label="Previous month">←</Link>
          <h2 className="cal-bar__title">{title}</h2>
          <Link href={qs(nextMonth)} className="btn btn--ghost btn--sm" aria-label="Next month">→</Link>
          {month !== today.slice(0, 7) && <Link href={qs(today.slice(0, 7))} className="small">Today</Link>}
        </div>
        <form action="/team/calendar" className="row cal-bar__filters">
          <input type="hidden" name="month" value={month} />
          {view === 'mine' && <input type="hidden" name="view" value="mine" />}
          {KINDS.map((k) => (
            <label key={k.key} className="check small"><input type="checkbox" name="show" value={k.key} defaultChecked={kinds.includes(k.key)} /> {k.label}</label>
          ))}
          <button className="btn btn--ghost btn--sm">Apply</button>
        </form>
      </div>

      <div className="card cal" role="grid" aria-label={title}>
        <div className="cal__head" role="row">{WEEKDAYS.map((d) => <div key={d} role="columnheader">{d}</div>)}</div>
        <div className="cal__grid">
          {days.map((d) => {
            const list = byDay.get(d) ?? [];
            const outside = !d.startsWith(month);
            return (
              <div key={d} role="gridcell" className={`cal__day${outside ? ' is-outside' : ''}${d === today ? ' is-today' : ''}`}>
                <Link href={`/team/calendar/new?day=${d}`} className="cal__num" title="Add an event on this day">{Number(d.slice(8))}</Link>
                <div className="cal__events">
                  {list.slice(0, 4).map((e) => <Event key={key(e)} e={e} />)}
                  {list.length > 4 && <a href={`#day-${d}`} className="cal__more">+{list.length - 4} more</a>}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="cal-legend small muted">
        <span><i className="cal-key cal-key--event" />Event</span>
        <span><i className="cal-key cal-key--outside" />My own calendar</span>
        {view === 'team' && <span><i className="cal-key cal-key--busy" />Teammate busy</span>}
        <span><i className="cal-key cal-key--task" />Task</span>
        <span><i className="cal-key cal-key--done" />Task done</span>
        <span><i className="cal-key cal-key--renewal" />Renewal</span>
        <span><i className="cal-key cal-key--invoice" />Invoice due</span>
        <span><i className="cal-key cal-key--late" />Overdue</span>
      </div>

      {/* The same month as a list: always shown on phones, and the target of "+N more" links. */}
      <div className="card cal-agenda">
        <div className="card__head"><h2>{title} as a list</h2><span className="small faint">{monthEvents.length}</span></div>
        {monthEvents.length === 0 ? <div className="empty">Nothing dated this month.</div> : (
          [...new Set(monthEvents.map((e) => e.day))].map((d) => (
            <section key={d} id={`day-${d}`}>
              <div className="time-day"><span>{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}{d === today ? ' · Today' : ''}</span></div>
              <ul className="list">
                {monthEvents.filter((e) => e.day === d).map((e) => (
                  <li key={key(e)} className="row row--between">
                    <span className={cls(e)} style={{ pointerEvents: 'none' }}><span className="cal-ev__dot" aria-hidden /></span>
                    <div className="grow">{e.kind === 'outside' ? <span className="item-title">{label(e)}</span> : <Link href={href(e)} className="item-title">{label(e)}</Link>}<div className="meta"><span>{sub(e)}</span></div></div>
                    {e.late && <span className="badge badge--red">Overdue</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}
