import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { calendarEvents, type CalendarEvent, type CalendarKind } from '@/lib/calendar';
import { listCalendarSources } from '@/lib/calendar-sync';
import { todayISO } from '@/lib/format';
import { addDays, weekStart } from '@/lib/time';
import { cls, Event, href, key, label, sub } from './display';
import { WeekGrid } from './WeekGrid';

export const metadata = { title: 'Calendar' };

const KINDS: { key: CalendarKind; label: string }[] = [
  { key: 'event', label: 'Events' }, { key: 'outside', label: 'Own calendars' }, { key: 'task', label: 'Task due dates' }, { key: 'renewal', label: 'Renewals' }, { key: 'invoice', label: 'Invoices due' },
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const DID: Record<string, string> = { added: 'Event added.', saved: 'Event saved.', deleted: 'Event deleted.' };

const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
/** "7–13 December 2026", "29 December 2026 – 4 January 2027". */
function weekTitle(from: string, to: string) {
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${fmt(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${fmt(from, { day: 'numeric', month: 'long' })} – ${fmt(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  return `${fmt(from, { day: 'numeric', month: 'long', year: 'numeric' })} – ${fmt(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; week?: string; who?: string; view?: string; show?: string | string[]; did?: string }> }) {
  const me = await staffPage();
  const sp = await searchParams;
  const today = todayISO();
  // Week mode when ?week= names a day (any day: its Monday is used); month mode otherwise.
  const weekly = /^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? '') && !Number.isNaN(Date.parse(sp.week!));
  const week = weekStart(weekly ? sp.week! : today);
  const month = weekly ? week.slice(0, 7) : /^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month! : today.slice(0, 7);
  const first = `${month}-01`;
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);
  const prevMonth = addDays(first, -1).slice(0, 7);
  const last = addDays(`${nextMonth}-01`, -1);
  const gridStart = weekly ? week : weekStart(first);
  const gridEnd = weekly ? addDays(week, 6) : addDays(weekStart(last), 6);
  // "My calendar": my tasks and my own calendar with titles. "Team calendar": everyone's, teammates' calendars as busy times.
  const view = sp.view === 'mine' || sp.who === 'mine' ? 'mine' : 'team';
  const shown = ([] as string[]).concat(sp.show ?? []).filter((k) => KINDS.some((x) => x.key === k)) as CalendarKind[];
  const kinds = shown.length ? shown : KINDS.map((k) => k.key);

  const [events, sources] = await Promise.all([
    calendarEvents(gridStart, gridEnd, { kinds, userId: view === 'mine' ? me.id : null, viewerId: me.id, busySpans: weekly }),
    listCalendarSources(me.id),
  ]);
  const days: string[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const title = weekly ? weekTitle(gridStart, gridEnd) : fmt(first, { month: 'long', year: 'numeric' });
  // Links keep whose calendar and the filters.
  const url = (p: Record<string, string>, v: string = view) => {
    const q = new URLSearchParams({ ...p, ...(v === 'mine' && { view: 'mine' }) });
    if (shown.length) shown.forEach((k) => q.append('show', k));
    return `/team/calendar?${q}`;
  };
  const here: Record<string, string> = weekly ? { week } : { month };
  const prev = weekly ? url({ week: addDays(week, -7) }) : url({ month: prevMonth });
  const next = weekly ? url({ week: addDays(week, 7) }) : url({ month: nextMonth });
  const isNow = weekly ? week === weekStart(today) : month === today.slice(0, 7);
  const listed = weekly ? events : events.filter((e) => e.day.startsWith(month));
  const lagos = new Date(Date.now() + 3_600_000);
  const nowMinutes = lagos.getUTCHours() * 60 + lagos.getUTCMinutes();

  return (
    <>
      <PageHead title="Calendar" sub="Events, task due dates, renewals, invoices due and the team's own calendars.">
        <Link href="/team/calendar/subscribe" className="btn btn--ghost btn--sm">{sources.length ? 'Calendar links' : 'Connect my calendar'}</Link>
        <Link href={`/team/calendar/new${isNow ? '' : `?day=${weekly ? gridStart : first}`}`} className="btn btn--sm">Add event</Link>
      </PageHead>
      {sp.did && DID[sp.did] && <p className="notice" role="status" style={{ marginBottom: 16 }}><span>{DID[sp.did]}</span></p>}
      {sources.filter((src) => src.error).map((src) => (
        <p key={src.id} className="notice notice--warn" style={{ marginBottom: 16 }}>
          <span>Hub couldn&apos;t read your {src.name} calendar lately: {src.error} <Link href="/team/calendar/subscribe#own">Check the link</Link></span>
        </p>
      ))}

      <nav className="tabs" aria-label="Whose calendar">
        <Link href={url(here, 'team')} className="tab" aria-current={view === 'team' ? 'page' : undefined}>Team calendar</Link>
        <Link href={url(here, 'mine')} className="tab" aria-current={view === 'mine' ? 'page' : undefined}>My calendar</Link>
      </nav>

      <div className="cal-bar">
        <div className="row">
          <nav className="seg" aria-label="Month or week">
            <Link href={url({ month })} aria-current={!weekly ? 'page' : undefined}>Month</Link>
            <Link href={url({ week: weekly ? week : month === today.slice(0, 7) ? weekStart(today) : weekStart(first) })} aria-current={weekly ? 'page' : undefined}>Week</Link>
          </nav>
          <Link href={prev} className="btn btn--ghost btn--sm" aria-label={weekly ? 'Previous week' : 'Previous month'}>←</Link>
          <h2 className="cal-bar__title">{title}</h2>
          <Link href={next} className="btn btn--ghost btn--sm" aria-label={weekly ? 'Next week' : 'Next month'}>→</Link>
          {!isNow && <Link href={weekly ? url({ week: weekStart(today) }) : url({ month: today.slice(0, 7) })} className="small">Today</Link>}
        </div>
        <form action="/team/calendar" className="row cal-bar__filters">
          {weekly ? <input type="hidden" name="week" value={week} /> : <input type="hidden" name="month" value={month} />}
          {view === 'mine' && <input type="hidden" name="view" value="mine" />}
          {KINDS.map((k) => (
            <label key={k.key} className="check small"><input type="checkbox" name="show" value={k.key} defaultChecked={kinds.includes(k.key)} /> {k.label}</label>
          ))}
          <button className="btn btn--ghost btn--sm">Apply</button>
        </form>
      </div>

      {weekly ? <WeekGrid days={days} events={events} today={today} nowMinutes={nowMinutes} label={title} /> : (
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
      )}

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

      {/* The same month or week as a list: always shown on phones, and the target of "+N more" links. */}
      <div className="card cal-agenda">
        <div className="card__head"><h2>{title} as a list</h2><span className="small faint">{listed.length}</span></div>
        {listed.length === 0 ? <div className="empty">Nothing dated this {weekly ? 'week' : 'month'}.</div> : (
          [...new Set(listed.map((e) => e.day))].map((d) => (
            <section key={d} id={`day-${d}`}>
              <div className="time-day"><span>{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}{d === today ? ' · Today' : ''}</span></div>
              <ul className="list">
                {listed.filter((e) => e.day === d).map((e) => (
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
