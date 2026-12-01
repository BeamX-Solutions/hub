import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { fmtDayYear, fmtMoney } from '@/lib/format';
import { balance, displayStatus, listInvoices, statusLabel, statusTone } from '@/lib/invoices';

export const metadata = { title: 'Invoices' };

export default async function PortalInvoices() {
  const me = await clientPage();
  // Only this client's sent and paid invoices (drafts and void ones are never shown).
  const rows = await listInvoices({ clientId: me.clientId, clientView: true });
  const owed = rows.filter((i) => i.status === 'sent').reduce((n, i) => n + balance(i), 0);
  return (
    <>
      <PageHead title="Invoices" sub={owed > 0 ? `${fmtMoney(owed)} due. Bank details are on each invoice.` : `Invoices from BeamX for ${me.clientName}.`} />
      <div className="card">
        {rows.length === 0 ? <Empty>No invoices yet.</Empty> : (
          <ul className="list">
            {rows.map((i) => {
              const st = displayStatus(i);
              return (
                <li key={i.id} className={`row row--between ${st === 'overdue' ? 'row--attention' : ''}`}>
                  <div className="grow">
                    <Link href={`/portal/invoices/${i.id}`} className="item-title">{i.number}</Link>
                    <div className="meta"><span>{fmtDayYear(i.issued_on)}</span><span>Due {fmtDayYear(i.due_on)}</span></div>
                  </div>
                  <span className={`badge badge--${statusTone[st]}`}>{statusLabel[st]}</span>
                  <span className="time-amount" style={{ minWidth: 120 }}>{fmtMoney(i.total, i.currency)}</span>
                  <a href={`/portal/invoices/${i.id}/pdf`} className="small">PDF</a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
