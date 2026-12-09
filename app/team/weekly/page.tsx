import Link from 'next/link';
import { Avatar, Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { aiOn } from '@/lib/report-ai';
import { listReports, thisMonday, weekLabel, weekRoster, type WeeklyReport } from '@/lib/weekly';

export const metadata = { title: 'Weekly reports' };

export default async function WeeklyReports({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const me = await staffPage();
  const { deleted } = await searchParams;
  const monday = thisMonday();
  const [roster, reports] = await Promise.all([weekRoster(monday), listReports(12)]);
  const mine = roster.find((p) => p.id === me.id)?.report_id;

  const weeks = new Map<string, WeeklyReport[]>();
  for (const r of reports) {
    const k = new Date(r.week_of).toISOString().slice(0, 10);
    if (k === monday) continue;
    weeks.set(k, [...(weeks.get(k) ?? []), r]);
  }
  const written = roster.filter((p) => p.report_id).length;

  return (
    <>
      <PageHead title="Weekly reports"
        sub={`Everyone writes one on Monday: what they did last week and what's next.${aiOn() ? ' Claude can turn a report into tasks and work log entries for you to approve.' : ''}`}>
        {mine
          ? <Link href={`/team/weekly/${mine}`} className="btn">Open my report</Link>
          : <Link href="/team/weekly/new" className="btn">Write this week&rsquo;s report</Link>}
      </PageHead>
      {deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Report deleted.</p>}

      <div className="grid2">
        <div className="card">
          <div className="card__head"><h2>This week</h2><span className="small faint">{weekLabel(monday)} · {written} of {roster.length} in</span></div>
          <ul className="list">
            {roster.map((p) => (
              <li key={p.id} className="row row--between">
                <span className="row"><Avatar name={p.name} /><span>{p.name}</span></span>
                {p.report_id
                  ? <Link href={`/team/weekly/${p.report_id}`} className="small">Read report</Link>
                  : p.id === me.id
                    ? <Link href="/team/weekly/new" className="small">Write yours</Link>
                    : <span className="small faint">Not written yet</span>}
              </li>
            ))}
          </ul>
        </div>

        <div className="card">
          <div className="card__head"><h2>Earlier weeks</h2></div>
          {weeks.size === 0 ? <Empty>No earlier reports yet. Past weeks show here, newest first.</Empty> : (
            <ul className="list">
              {[...weeks].map(([week, rows]) => (
                <li key={week}>
                  <div className="item-title">{weekLabel(week)}</div>
                  <div className="meta">
                    {rows.map((r) => (
                      <span key={r.id}><Link href={`/team/weekly/${r.id}`}>{r.author_name}</Link> <span className="faint">{timeAgo(r.updated_at)}</span></span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
