import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDayYear, fmtMoney } from '@/lib/format';
import { getSettings } from '@/lib/settings';
import { balance, displayStatus, listInvoices, outstanding, statusLabel, statusTone, type InvoiceStatus } from '@/lib/invoices';

export const metadata = { title: 'Invoices' };

const VIEWS = [
  { key: 'all', label: 'All' }, { key: 'draft', label: 'Drafts' }, { key: 'unpaid', label: 'Unpaid' },
  { key: 'paid', label: 'Paid' }, { key: 'void', label: 'Void' },
] as const;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ view?: string; deleted?: string }> }) {
  const me = await staffPage();
  const sp = await searchParams;
  const view = VIEWS.some((v) => v.key === sp.view) ? sp.view! : 'all';
  const [rows, owed, settings] = await Promise.all([
    listInvoices({ status: view === 'all' ? null : (view as InvoiceStatus | 'unpaid') }),
    outstanding(),
    getSettings(),
  ]);
  const missing = !settings.bank_account_number || !settings.company_email;
  return (
    <>
      <PageHead title="Invoices" sub="Fixed-price invoices, numbered on from your last Zoho invoice. Clients see sent invoices in their portal.">
        <Link href="/team/invoices/plans" className="btn btn--ghost">Plans</Link>
        {me.isAdmin && <Link href="/team/settings" className="btn btn--ghost">Invoice settings</Link>}
        <Link href="/team/invoices/new" className="btn">New invoice</Link>
      </PageHead>
      {sp.deleted && <p className="notice" role="status" style={{ marginBottom: 16 }}>Draft deleted.</p>}
      {missing && (
        <p className="notice notice--info" style={{ marginBottom: 16 }}>
          Your bank details and contact email aren&rsquo;t set yet, so they won&rsquo;t appear on invoices.{' '}
          {me.isAdmin ? <a href="/team/settings">Add them in Settings</a> : 'Ask an admin to add them in Settings.'}
        </p>
      )}

      <div className="stats">
        <Link href="/team/invoices?view=unpaid" className="card stat stat--blue">
          <div className="muted">Outstanding ({owed.count})</div><div className="stat__value">{fmtMoney(owed.owed)}</div>
        </Link>
        <Link href="/team/invoices?view=unpaid" className={`card stat ${owed.overdueCount ? 'stat--red' : ''}`}>
          <div className="muted">Overdue ({owed.overdueCount})</div><div className="stat__value">{fmtMoney(owed.overdue)}</div>
        </Link>
      </div>

      <nav className="tabs" aria-label="Filter invoices">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.key === 'all' ? '/team/invoices' : `/team/invoices?view=${v.key}`} className="tab" aria-current={view === v.key ? 'page' : undefined}>{v.label}</Link>
        ))}
      </nav>

      <div className="card">
        {rows.length === 0 ? <Empty>{view === 'all' ? <>No invoices yet. <Link href="/team/invoices/new">Create the first one</Link>.</> : 'Nothing here.'}</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Invoice</th><th>Client</th><th>Date</th><th>Due</th><th>Status</th><th className="num">Total</th><th className="num">Balance</th></tr></thead>
              <tbody>
                {rows.map((i) => {
                  const st = displayStatus(i);
                  return (
                    <tr key={i.id}>
                      <td><Link href={`/team/invoices/${i.id}`} className="item-title">{i.number}</Link></td>
                      <td>{i.client_name}{i.client_id == null && <> <span className="badge badge--grey">One-off</span></>}</td>
                      <td className="small nowrap">{fmtDayYear(i.issued_on)}</td>
                      <td className="small nowrap">{fmtDayYear(i.due_on)}</td>
                      <td><span className={`badge badge--${statusTone[st]}`}>{statusLabel[st]}</span></td>
                      <td className="num">{fmtMoney(i.total, i.currency)}</td>
                      <td className="num">{i.status === 'void' ? <span className="faint">—</span> : fmtMoney(balance(i), i.currency)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
