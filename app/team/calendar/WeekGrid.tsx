import Link from 'next/link';
import type { CalendarEvent } from '@/lib/calendar';
import { Event, key } from './display';

// One week as a grid of days and hours (Lagos time). Timed entries sit at their time, side by side when they
// overlap; all-day entries, task due dates, renewals and invoices go in the row above. Server-rendered, no script.

const HOUR_PX = 44;
const MIN_PX = 20;   // the shortest an entry is drawn
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

type Placed = { e: CalendarEvent; start: number; end: number; lane: number; lanes: number };

/** Start and end in minutes: events with no end last an hour (as in the feed), other entries half an hour. */
function stretch(e: CalendarEvent): [number, number] {
  const s = mins(e.start_time!);
  const end = e.end_time ? mins(e.end_time) : s + (e.kind === 'event' ? 60 : 30);
  return [s, Math.min(Math.max(end, s + 15), 1440)];
}

/** Lays out one day's timed entries: each overlapping group shares the width, one lane per entry at a time. */
function layout(list: CalendarEvent[]): Placed[] {
  const items = list.map((e) => { const [start, end] = stretch(e); return { e, start, end, lane: 0, lanes: 1 }; })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed[] = [];
  let group: Placed[] = [], laneEnds: number[] = [], groupEnd = -1;
  const close = () => { for (const p of group) p.lanes = laneEnds.length; out.push(...group); group = []; laneEnds = []; };
  for (const p of items) {
    if (group.length && p.start >= groupEnd) close();
    groupEnd = group.length ? Math.max(groupEnd, p.end) : p.end;
    let lane = laneEnds.findIndex((end) => end <= p.start);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(p.end); } else laneEnds[lane] = p.end;
    p.lane = lane;
    group.push(p);
  }
  close();
  return out;
}

export function WeekGrid({ days, events, today, nowMinutes, label }: {
  days: string[]; events: CalendarEvent[]; today: string; nowMinutes: number; label: string;
}) {
  const timed = events.filter((e) => e.start_time);
  // 08:00–19:00, stretched to fit anything earlier or later this week.
  const startHour = Math.min(8, ...timed.map((e) => Math.floor(stretch(e)[0] / 60)));
  const endHour = Math.max(19, ...timed.map((e) => Math.ceil(stretch(e)[1] / 60)));
  const top = (m: number) => ((m - startHour * 60) / 60) * HOUR_PX;
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const height = hours.length * HOUR_PX;

  return (
    <div className="card wk" role="grid" aria-label={label}>
      <div className="wk__row wk__head" role="row">
        <div />
        {days.map((d) => (
          <div key={d} role="columnheader" className={d === today ? 'is-today' : undefined}>
            <Link href={`/team/calendar/new?day=${d}`} title="Add an event on this day">
              <span className="wk__dow">{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span>
              <span className="wk__num">{Number(d.slice(8))}</span>
            </Link>
          </div>
        ))}
      </div>
      <div className="wk__row wk__allday" role="row">
        <div className="wk__gutter small faint">All day</div>
        {days.map((d) => (
          <div key={d} role="gridcell" className="cal__events">
            {events.filter((e) => e.day === d && !e.start_time).map((e) => <Event key={key(e)} e={e} />)}
          </div>
        ))}
      </div>
      <div className="wk__row wk__body" style={{ height }}>
        <div className="wk__gutter" aria-hidden>
          {hours.map((h) => <span key={h} style={{ top: top(h * 60) }}>{String(h).padStart(2, '0')}:00</span>)}
        </div>
        {days.map((d) => (
          <div key={d} role="gridcell" className={`wk__col${d === today ? ' is-today' : ''}`} style={{ backgroundSize: `100% ${HOUR_PX}px` }}>
            {layout(timed.filter((e) => e.day === d)).map((p) => (
              <Event key={key(p.e)} e={p.e} className="wk__ev" style={{
                top: top(p.start), height: Math.max(MIN_PX, top(p.end) - top(p.start) - 2),
                left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`, width: `calc(${100 / p.lanes}% - 4px)`,
              }} />
            ))}
            {d === today && nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60 && (
              <div className="wk__now" style={{ top: top(nowMinutes) }} aria-label="Now" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
