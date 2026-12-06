import { fmtDateTime, fmtDayYear } from '@/lib/format';
import type { DayBar } from '@/lib/uptime';
import { fmtDuration, fmtPct } from '@/lib/uptime';
import type { StatusBoardData } from '@/lib/status';

// Client-facing status: an overall line, each site with a bar per day, and recent outages. Used by the portal's
// Status page and the public /status/<token> page; `showAddress` is off on the public one.

const barClass = (b: DayBar) => (b.pct == null ? 'is-none' : b.down_seconds === 0 ? '' : b.down_minutes < 30 ? 'is-minor' : 'is-bad');
const barTitle = (b: DayBar) => {
  const day = fmtDayYear(b.day);
  if (b.pct == null) return `${day}: not monitored yet`;
  return b.down_seconds === 0 ? `${day}: no problems` : `${day}: ${fmtPct(b.pct)} online, down for ${fmtDuration(b.down_minutes)}`;
};
const minutesBetween = (a: Date, b: Date | null) => Math.round(((b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()) / 60000);

export function StatusBoard({ data, showAddress = false }: { data: StatusBoardData; showAddress?: boolean }) {
  const { sites, outages } = data;
  const down = sites.filter((s) => s.status === 'down');
  const known = sites.filter((s) => s.status !== 'unknown');
  const overall = down.length
    ? { cls: 'status-banner--bad', text: down.length === 1 ? `${down[0].name} is having problems. We're on it.` : `${down.length} sites are having problems. We're on it.` }
    : known.length
      ? { cls: 'status-banner--ok', text: sites.length === 1 ? 'Everything is online.' : 'All sites are online.' }
      : { cls: '', text: 'Checking your sites. Results appear within a few minutes.' };

  return (
    <div className="stack">
      <div className={`status-banner ${overall.cls}`} role="status">
        <span className={`dot ${down.length ? 'dot--down' : known.length ? 'dot--up' : ''}`} />
        <strong>{overall.text}</strong>
      </div>

      <div className="card">
        <ul className="list status-sites">
          {sites.map((s) => (
            <li key={s.id}>
              <div className="row row--between">
                <div className="grow">
                  <div className="item-title">{s.name}</div>
                  <div className="meta">
                    {showAddress && <span>{s.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>}
                    <span>{fmtPct(s.uptime90)} online over 90 days</span>
                  </div>
                </div>
                {s.status === 'down'
                  ? <span className="badge badge--red"><span className="dot dot--down" />Having problems</span>
                  : s.status === 'up'
                    ? <span className="badge badge--green"><span className="dot dot--up" />Online</span>
                    : <span className="badge badge--grey">Checking soon</span>}
              </div>
              <div className="uptime-bars" role="img" aria-label={`${s.name}: ${s.bars.filter((b) => b.down_seconds > 0).length} days with problems in the last 90 days`}>
                {s.bars.map((b) => <span key={b.day} className={barClass(b)} title={barTitle(b)} />)}
              </div>
              <div className="uptime-bars__legend small faint">
                <span className="wide-only">90 days ago</span><span className="narrow-only">30 days ago</span>
                <span>Today</span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <div className="card__head"><h2>Recent problems</h2></div>
        {outages.length === 0 ? <div className="empty">No problems in the last 90 days.</div> : (
          <ul className="list">
            {outages.map((o) => (
              <li key={o.id} className="row row--between">
                <div className="grow">
                  <div className="item-title">{o.site}</div>
                  <div className="meta"><span>{fmtDateTime(o.started_at)}</span></div>
                </div>
                {o.ended_at
                  ? <span className="small muted nowrap">Down for {fmtDuration(minutesBetween(o.started_at, o.ended_at))}</span>
                  : <span className="badge badge--red">Ongoing</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
