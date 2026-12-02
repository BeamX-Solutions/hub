import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDayYear, fmtMoney } from '@/lib/format';
import { listPlans, perLabel } from '@/lib/plans';

export const metadata = { title: 'Plans' };

export default async function PlansPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await staffPage();
  const { deleted } = await searchParams;
  const plans = await listPlans();
  const monthly = plans.filter((p) => !p.paused_at).reduce((n, p) => n + Number(p.total) / (p.frequency === 'monthly' ? 1 : p.frequency === 'quarterly' ? 3 : 12), 0);
  return (
    <>
      <PageHead title="Plans" crumbs={<Link href="/team/invoices">Invoices</Link>}
        sub="Maintenance and hosting plans: what each client gets, and the invoice Hub makes for it every month, quarter or year.">
        <Link href="/team/invoices/plans/new" className="btn">New plan</Link>
      </PageHead>
      {deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Plan deleted. Invoices it already made are kept.</p>}
      {plans.length > 0 && (
        <div className="stats">
          <div className="card stat"><div className="muted">Active plans</div><div className="stat__value">{plans.filter((p) => !p.paused_at).length}</div></div>
          <div className="card stat stat--blue"><div className="muted">Billed per month, on average</div><div className="stat__value">{fmtMoney(Math.round(monthly))}</div></div>
        </div>
      )}
      <div className="card">
        {plans.length === 0 ? <Empty>No plans yet. <Link href="/team/invoices/plans/new">Add the first one</Link>, e.g. a monthly website care plan.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Plan</th><th>Client</th><th className="num">Price</th><th>Next invoice</th><th>Sending</th></tr></thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/team/invoices/plans/${p.id}`} className="item-title">{p.name}</Link>{p.paused_at && <span className="badge badge--grey" style={{ marginLeft: 8 }}>Paused</span>}</td>
                    <td className="small"><Link href={`/team/clients/${p.client_id}`}>{p.client_name}</Link></td>
                    <td className="num small nowrap">{fmtMoney(p.total)} {perLabel[p.frequency]}</td>
                    <td className="small nowrap">{p.paused_at ? <span className="faint">–</span> : fmtDayYear(p.next_issue)}</td>
                    <td className="small">{p.auto_send ? 'Automatic' : 'Draft for the team'}</td>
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
