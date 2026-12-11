import 'server-only';
import { db } from './db';
import { todayISO } from './format';
import { addDays } from './time';

// How full each team member's coming days are, for suggesting who should take new work: open tasks, tasks due,
// meetings (their own calendar plus Hub events they're in) and days away. Totals only, never titles.
// Not a server action: callers check the session first.

const DAY_START = 9 * 60, DAY_END = 17 * 60; // a working day, 09:00–17:00 Lagos, weekdays only
const DAY_HOURS = (DAY_END - DAY_START) / 60;

export type Load = {
  id: number; name: string;
  openTasks: number;    // open tasks they're on
  dueSoon: number;      // …due by the end of the period (overdue ones included)
  meetingHours: number; // timed entries within working hours, overlaps counted once
  daysAway: number;     // weekdays with an all-day entry in their own calendar or an all-day Hub event they're in
  freeHours: number;    // working hours left
  capacity: number;     // working hours in the period
};

type Entry = { user_id: number; day: string; s: string | null; e: string | null };
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const isWeekday = (day: string) => { const d = new Date(`${day}T00:00:00Z`).getUTCDay(); return d >= 1 && d <= 5; };

/** The pure part: per person, which weekdays they're away and how many minutes of meetings they have. */
export function computeLoad(
  people: { id: number; name: string; openTasks: number; dueSoon: number }[], entries: Entry[], days: string[],
): Load[] {
  const workdays = days.filter(isWeekday);
  return people.map((p) => {
    let away = 0, meeting = 0;
    for (const day of workdays) {
      const mine = entries.filter((x) => x.user_id === p.id && x.day === day);
      if (mine.some((x) => !x.s)) { away++; continue; }
      // Clip to the working day, then merge overlaps.
      const spans = mine.map((x): [number, number] => {
        const s = mins(x.s!), e = x.e ? mins(x.e) : s + 60;
        return [Math.max(s, DAY_START), Math.min(e, DAY_END)];
      }).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
      let end = -1;
      for (const [s, e] of spans) {
        if (s >= end) { meeting += e - s; end = e; } else if (e > end) { meeting += e - end; end = e; }
      }
    }
    const capacity = workdays.length * DAY_HOURS;
    const meetingHours = Math.round(meeting / 6) / 10;
    return { ...p, meetingHours, daysAway: away, capacity, freeHours: Math.max(0, Math.round((capacity - away * DAY_HOURS - meetingHours) * 10) / 10) };
  });
}

/** Every active team member's load from `from` for `days` days (the next 7 by default). */
export async function teamWorkload(from = todayISO(), days = 7): Promise<Load[]> {
  const sql = db();
  const to = addDays(from, days - 1);
  const [people, entries] = await Promise.all([
    sql<{ id: number; name: string; openTasks: number; dueSoon: number }[]>`
      select u.id, u.name,
        (select count(*)::int from task_assignees ta join tasks t on t.id = ta.task_id where ta.user_id = u.id and t.status <> 'done') as "openTasks",
        (select count(*)::int from task_assignees ta join tasks t on t.id = ta.task_id where ta.user_id = u.id and t.status <> 'done' and t.due_on <= ${to}) as "dueSoon"
      from users u where u.kind = 'staff' and u.active order by lower(u.name)`,
    sql<Entry[]>`
      select b.user_id, b.day::text as day, to_char(b.start_time, 'HH24:MI') as s, to_char(b.end_time, 'HH24:MI') as e
      from calendar_busy b where b.busy and b.day between ${from} and ${to}
      union all
      select p.user_id, x.day::text, to_char(x.start_time, 'HH24:MI'), to_char(x.end_time, 'HH24:MI')
      from calendar_events x join calendar_event_people p on p.event_id = x.id where x.day between ${from} and ${to}`,
  ]);
  const list: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) list.push(d);
  return computeLoad(people, entries, list);
}

/** "away 3 days", "only 6 h free": why someone's coming week is too full for new work, or null if it isn't. */
export function tooFull(l: Load): string | null {
  if (l.daysAway >= 3) return `is away ${l.daysAway} days in the next week`;
  if (l.freeHours < DAY_HOURS) return `has only ${l.freeHours} h free in the next week`;
  return null;
}

/** The person among `pool` with the most free time (fewest open tasks on a tie), if clearly freer than `than`. */
export function freest(pool: Load[], than: Load): Load | null {
  const best = [...pool].filter((l) => l.id !== than.id).sort((a, b) => b.freeHours - a.freeHours || a.openTasks - b.openTasks)[0];
  return best && best.freeHours >= 2 * DAY_HOURS && best.freeHours > than.freeHours + DAY_HOURS ? best : null;
}
