import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { isReportMonth, lastMonth, monthLabel, reportsOverview, shiftMonth, thisMonth as currentMonth } from '@/lib/reports';

export const metadata = { title: 'Reports' };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await staffPage();
  const sp = await searchParams;
  const thisMonth = currentMonth();
  const month = isReportMonth(sp.month) ? sp.month : lastMonth();
  const rows = await reportsOverview(month);
  const published = rows.filter((r) => r.published_at).length;
  return (
    <>
      <PageHead title="Monthly reports" sub="One report per client per month: work done, requests, renewals and invoices. Add a note, then publish it to the client." />
      <div className="week-bar">
        <div className="row">
          <Link href={`/team/reports?month=${shiftMonth(month, -1)}`} className="btn btn--ghost btn--sm" aria-label="Previous month">←</Link>
          <strong>{monthLabel(month)}</strong>
          {month < thisMonth && <Link href={`/team/reports?month=${shiftMonth(month, 1)}`} className="btn btn--ghost btn--sm" aria-label="Next month">→</Link>}
          {month === thisMonth && <span className="badge badge--amber">In progress</span>}
        </div>
        <span className="small muted">{published} of {rows.length} published</span>
      </div>
      <div className="card">
        {rows.length === 0 ? <Empty>No clients yet.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Client</th><th className="num">Work items</th><th className="num">Requests done</th><th>Note</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.client_id}>
                    <td><Link href={`/team/reports/${r.client_id}/${month}`} className="item-title">{r.client_name}</Link></td>
                    <td className="num">{r.work || <span className="faint">0</span>}</td>
                    <td className="num">{r.completed || <span className="faint">0</span>}</td>
                    <td className="small">{r.has_note ? 'Written' : <span className="faint">—</span>}</td>
                    <td>{r.published_at ? <span className="badge badge--green" title={fmtDateTime(r.published_at)}>Published</span> : <span className="badge badge--grey">Not published</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
