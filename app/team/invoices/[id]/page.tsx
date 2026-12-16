import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { InvoiceView } from '@/components/InvoiceView';
import { PageHead } from '@/components/ui';
import { fmtDateTime, todayISO } from '@/lib/format';
import { balance, getInvoice, invoiceItems, invoicePayments } from '@/lib/invoices';
import { getSettings } from '@/lib/settings';
import { manageInvoice, payInvoice, sendInvoice } from '../actions';

export const metadata = { title: 'Invoice' };

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const id = Number((await params).id);
  const inv = Number.isInteger(id) && id > 0 ? await getInvoice(id) : null;
  if (!inv) notFound();
  const { saved } = await searchParams;
  const [items, payments, s] = await Promise.all([invoiceItems(inv.id), invoicePayments(inv.id), getSettings()]);
  const owed = balance(inv);

  return (
    <>
      <PageHead title={inv.number} crumbs={<Link href="/team/invoices">Invoices</Link>}
        sub={<>{inv.client_id != null ? <Link href={`/team/clients/${inv.client_id}`}>{inv.client_name}</Link> : <>{inv.client_name} (one-off, not in Hub)</>}{inv.sent_at ? ` · sent ${fmtDateTime(inv.sent_at)}` : ' · draft, not sent'}{inv.plan_id && <> · from the <Link href={`/team/invoices/plans/${inv.plan_id}`}>{inv.plan_name}</Link> plan</>}</>}>
        <a href={`/team/invoices/${inv.id}/pdf`} className="btn btn--ghost">Download PDF</a>
        {inv.status === 'draft' && <Link href={`/team/invoices/${inv.id}/edit`} className="btn btn--ghost">Edit</Link>}
      </PageHead>
      {saved && <p className="notice" role="status" style={{ marginBottom: 16 }}>Saved.</p>}

      <div className="grid2">
        <InvoiceView inv={inv} items={items} payments={payments} s={s} />
        <div className="stack">
          {inv.status === 'draft' && (
            <div className="card">
              <div className="card__head"><h2>{inv.client_id != null ? 'Send to client' : 'Send'}</h2></div>
              <div className="card__body stack">
                <p className="small muted" style={{ margin: 0 }}>
                  {inv.client_id != null
                    ? <>Emails {inv.client_name}&rsquo;s portal users (and their contact email), and shows the invoice in their portal.</>
                    : inv.client_email
                      ? <>Emails the invoice with the PDF to {inv.client_email}.</>
                      : <>There&rsquo;s no email address on it, so this only marks it as sent: download the PDF and send it yourself, or add an email with Edit first.</>}
                  {' '}A sent invoice can&rsquo;t be edited.
                </p>
                <ActionForm action={sendInvoice} reset={false}>
                  <input type="hidden" name="id" value={inv.id} />
                  <SubmitButton pending="Sending…" confirm={`Email ${inv.number} to ${inv.client_name}? It can't be edited after.`}>Send invoice</SubmitButton>
                </ActionForm>
              </div>
            </div>
          )}
          {inv.status === 'sent' && (
            <div className="card">
              <div className="card__head"><h2>Record a payment</h2></div>
              <div className="card__body">
                <ActionForm action={payInvoice}>
                  <input type="hidden" name="id" value={inv.id} />
                  <div className="field">
                    <label htmlFor="amount">Amount received ({inv.currency})</label>
                    <input id="amount" name="amount" inputMode="decimal" required defaultValue={owed} />
                  </div>
                  <div className="field">
                    <label htmlFor="paidOn">Paid on</label>
                    <input id="paidOn" name="paidOn" type="date" required defaultValue={todayISO()} max={todayISO()} />
                  </div>
                  <div className="field">
                    <label htmlFor="note">Note (optional)</label>
                    <input id="note" name="note" maxLength={200} placeholder="e.g. Bank transfer, ref 0042" />
                  </div>
                  <SubmitButton pending="Saving…" confirm="Record this payment against the invoice?">Record payment</SubmitButton>
                </ActionForm>
              </div>
            </div>
          )}
          {(inv.status === 'draft' || (inv.status === 'sent' && Number(inv.amount_paid) === 0)) && (
            <div className="card">
              <div className="card__head"><h2>{inv.status === 'draft' ? 'Delete draft' : 'Void invoice'}</h2></div>
              <div className="card__body stack">
                <p className="small muted" style={{ margin: 0 }}>
                  {inv.status === 'draft' ? 'Removes the draft. Its number is not reused.' : 'For invoices sent by mistake. It stays on record, marked Void, and no longer counts as owed. Issue a new invoice if needed.'}
                </p>
                <ActionForm action={manageInvoice} reset={false} className="row">
                  <input type="hidden" name="id" value={inv.id} />
                  <input type="hidden" name="op" value={inv.status === 'draft' ? 'delete' : 'void'} />
                  <ConfirmButton confirm={inv.status === 'draft' ? 'Delete this draft?' : `Void ${inv.number}?`}>{inv.status === 'draft' ? 'Delete draft' : 'Void invoice'}</ConfirmButton>
                </ActionForm>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
