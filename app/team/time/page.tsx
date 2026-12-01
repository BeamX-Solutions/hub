import Link from 'next/link';
import { AutoSubmitSelect } from '@/components/forms';
import { Avatar, Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDayYear, todayISO } from '@/lib/format';
import { addDays, fmtDuration, getTimer, listEntries, taskOptions, weekStart, type TimeEntry } from '@/lib/time';
import { listStaff } from '@/lib/users';
import { projectOptions } from '@/lib/vault';
import { EntryForm, TimerCard } from './parts';

export const metadata = { title: 'Time' };

const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export default async function TimePage({ searchParams }: { searchParams: Promise<{ week?: string; who?: string; saved?: string; deleted?: string }> }) {
  const me = await staffPage();
  const sp = await searchParams;
  const today = todayISO();
  const monday = weekStart(/^\d{4}-\d{2}-\d{2}$/.test(sp.week ?? '') ? sp.week! : today);
  const sunday = addDays(monday, 6);
  const who = sp.who ?? 'mine';
  const userId = who === 'all' ? null : /^\d+$/.test(who) ? Number(who) : me.id;

  const [entries, timer, clients, projects, tasks, staff] = await Promise.all([
    listEntries({ userId, from: monday, to: sunday }), getTimer(me.id), clientOptions(), projectOptions(), taskOptions(), listStaff(),
  ]);
  const o = { clients, projects, tasks };
  const total = entries.reduce((n, e) => n + e.minutes, 0);
  const billable = entries.filter((e) => e.billable).reduce((n, e) => n + e.minutes, 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, 6 - i))
    .map((d) => ({ day: d, items: entries.filter((e) => e.worked_on.toISOString().slice(0, 10) === d) }))
    .filter((d) => d.items.length);
  const link = (extra: Record<string, string>) => `/team/time?${new URLSearchParams({ ...(who !== 'mine' && { who }), ...extra })}`;
  const showPerson = userId !== me.id;
  const canEdit = (e: TimeEntry) => (e.user_id === me.id || me.isAdmin) && !e.invoice_id;

  return (
    <>
      <PageHead title="Time" sub="Log what you worked on. Billable time feeds into invoices.">
        <Link href="/team/time/report" className="btn btn--ghost">Report</Link>
      </PageHead>

      {sp.saved && <p className="notice" role="status" style={{ marginBottom: 16 }}>Saved.</p>}
      {sp.deleted && <p className="notice" role="status" style={{ marginBottom: 16 }}>Entry deleted.</p>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card__head"><h2>Timer</h2>{timer && <span className="badge badge--green">Running</span>}</div>
        <div className="card__body"><TimerCard timer={timer} o={o} /></div>
      </div>

      <details className="card disclosure-card" style={{ marginBottom: 24 }} open={entries.length === 0}>
        <summary className="card__head"><h2>Log time</h2><span className="small faint">for work you didn&rsquo;t time</span></summary>
        <div className="card__body"><EntryForm o={o} today={today} /></div>
      </details>

      <div className="week-bar">
        <div className="row">
          <Link href={link({ week: addDays(monday, -7) })} className="btn btn--ghost btn--sm" aria-label="Previous week">←</Link>
          <strong>{fmtDayYear(`${monday}T00:00:00Z`).replace(/ \d{4}$/, '')} – {fmtDayYear(`${sunday}T00:00:00Z`)}</strong>
          <Link href={link({ week: addDays(monday, 7) })} className="btn btn--ghost btn--sm" aria-label="Next week">→</Link>
          {monday !== weekStart(today) && <Link href={link({})} className="small">This week</Link>}
        </div>
        <form action="/team/time" className="row">
          <input type="hidden" name="week" value={monday} />
          <AutoSubmitSelect name="who" defaultValue={who} aria-label="Whose time">
            <option value="mine">My time</option>
            <option value="all">Everyone</option>
            {staff.filter((s) => s.active && s.id !== me.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </AutoSubmitSelect>
          <noscript><button className="btn btn--ghost btn--sm">Show</button></noscript>
        </form>
      </div>

      <div className="stats">
        <div className="card stat"><div className="muted">This week</div><div className="stat__value">{fmtDuration(total)}</div></div>
        <div className="card stat stat--blue"><div className="muted">Billable</div><div className="stat__value">{fmtDuration(billable)}</div></div>
        <div className="card stat"><div className="muted">Not billable</div><div className="stat__value">{fmtDuration(total - billable)}</div></div>
      </div>

      <div className="card">
        {days.length === 0 ? <Empty>No time logged this week.</Empty> : days.map((d) => (
          <section key={d.day} aria-label={dayLabel(d.day)}>
            <div className="time-day"><span>{dayLabel(d.day)}</span><span>{fmtDuration(d.items.reduce((n, e) => n + e.minutes, 0))}</span></div>
            <ul className="list">
              {d.items.map((e) => (
                <li key={e.id} className="row row--between">
                  {showPerson && <Avatar name={e.user_name} />}
                  <div className="grow">
                    <div className="item-title">{e.note ?? e.task_title ?? 'Time logged'}</div>
                    <div className="meta">
                      <span>{e.client_name ?? 'Internal'}</span>
                      {e.project_name && <span>{e.project_name}</span>}
                      {e.task_title && e.task_id && <Link href={`/team/tasks/${e.task_id}`}>{e.note ? e.task_title : 'task'}</Link>}
                      {showPerson && <span>{e.user_name}</span>}
                    </div>
                  </div>
                  {e.invoice_id ? <span className="badge badge--violet">Invoiced</span> : e.billable ? <span className="badge badge--blue">Billable</span> : <span className="badge badge--grey">Not billable</span>}
                  <span className="time-amount">{fmtDuration(e.minutes)}</span>
                  {canEdit(e) ? <Link href={`/team/time/${e.id}`} className="small">Edit</Link> : <span className="small" style={{ width: 24 }} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
