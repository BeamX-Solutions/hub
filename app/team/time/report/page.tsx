import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { todayISO } from '@/lib/format';
import { fmtDuration, report, type ReportRow } from '@/lib/time';

export const metadata = { title: 'Time report' };

const isDay = (s?: string) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && !Number.isNaN(Date.parse(s!));

function Table({ title, rows, linkFor }: { title: string; rows: ReportRow[]; linkFor?: (r: ReportRow) => string | null }) {
  const total = rows.reduce((n, r) => n + r.minutes, 0), billable = rows.reduce((n, r) => n + r.billable, 0);
  return (
    <div className="card">
      <div className="card__head"><h2>{title}</h2></div>
      {rows.length === 0 ? <Empty>No time in this period.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>{title.replace('By ', '')}</th><th className="num">Total</th><th className="num">Billable</th><th className="num">Not billable</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const href = linkFor?.(r);
                return (
                  <tr key={`${r.key}`}>
                    <td>{href ? <Link href={href} className="item-title">{r.name}</Link> : <span className="item-title">{r.name}</span>}</td>
                    <td className="num">{fmtDuration(r.minutes)}</td>
                    <td className="num">{fmtDuration(r.billable)}</td>
                    <td className="num faint">{fmtDuration(r.minutes - r.billable)}</td>
                  </tr>
                );
              })}
              <tr className="table__total"><td>Total</td><td className="num">{fmtDuration(total)}</td><td className="num">{fmtDuration(billable)}</td><td className="num">{fmtDuration(total - billable)}</td></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default async function TimeReportPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; client?: string }> }) {
  await staffPage();
  const sp = await searchParams;
  const today = todayISO();
  const from = isDay(sp.from) ? sp.from! : `${today.slice(0, 7)}-01`;
  const to = isDay(sp.to) ? sp.to! : today;
  const clientId = /^\d+$/.test(sp.client ?? '') ? Number(sp.client) : null;
  const [byClient, byPerson, clients] = await Promise.all([
    report('client', { from, to, clientId }), report('person', { from, to, clientId }), clientOptions(),
  ]);
  const qs = new URLSearchParams({ from, to, ...(clientId && { client: String(clientId) }) }).toString();

  return (
    <>
      <PageHead title="Time report" crumbs={<Link href="/team/time">Time</Link>} sub="Hours by client and by person for any period. This month by default.">
        <a href={`/team/time/report/csv?${qs}`} className="btn btn--ghost">Download CSV</a>
      </PageHead>
      <form className="filters" action="/team/time/report">
        <label className="small muted" htmlFor="r-from">From</label>
        <input id="r-from" name="from" type="date" defaultValue={from} style={{ width: 'auto' }} />
        <label className="small muted" htmlFor="r-to">to</label>
        <input id="r-to" name="to" type="date" defaultValue={to} style={{ width: 'auto' }} />
        <select name="client" defaultValue={clientId ?? ''} aria-label="Client">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn btn--ghost btn--sm">Show</button>
      </form>
      <div className="cols2">
        <Table title="By client" rows={byClient} linkFor={(r) => (r.key ? `/team/clients/${r.key}` : null)} />
        <Table title="By person" rows={byPerson} />
      </div>
    </>
  );
}
