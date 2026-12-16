import { fmtDayYear } from '@/lib/format';
import { balance, displayStatus, statusLabel, statusTone, type Invoice, type InvoiceItem, type Payment } from '@/lib/invoices';
import type { Settings } from '@/lib/settings';

const money = (n: number | string) => Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An invoice on screen, laid out like the PDF (and BeamX's Zoho invoices). */
export function InvoiceView({ inv, items, payments, s }: { inv: Invoice; items: InvoiceItem[]; payments: Payment[]; s: Settings }) {
  const st = displayStatus(inv);
  return (
    <article className="invoice card">
      <header className="invoice__top">
        <div>
          <div className="invoice__title">INVOICE</div>
          <div className="invoice__number">Invoice# {inv.number}</div>
          <div className="invoice__due-label">Balance Due</div>
          <div className="invoice__due">{inv.currency}{money(balance(inv))}</div>
          <span className={`badge badge--${statusTone[st]}`} style={{ marginTop: 8 }}>{statusLabel[st]}</span>
        </div>
        <div className="invoice__from">
          <img className="invoice__logo" src="/invoice-logo.jpg" width={200} height={131} alt="BeamX Solutions" />
          <strong>{s.company_name}</strong>
          {[...s.company_address.split('\n'), s.company_phone, s.company_email, s.company_website].filter(Boolean).map((l) => <span key={l}>{l}</span>)}
        </div>
      </header>

      <section className="invoice__meta">
        <dl>
          <dt>Invoice Date :</dt><dd>{fmtDayYear(inv.issued_on)}</dd>
          <dt>Terms :</dt><dd>{inv.terms}</dd>
          <dt>Due Date :</dt><dd>{fmtDayYear(inv.due_on)}</dd>
        </dl>
        <div>
          <div className="invoice__label">Bill To</div><strong>{inv.client_name}</strong>
          {inv.bill_address?.split('\n').map((l, i) => <div key={i} className="small">{l}</div>)}
        </div>
      </section>

      <div className="table-wrap">
        <table className="invoice__items">
          <thead><tr><th>#</th><th>Item &amp; Description</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.id}><td>{i + 1}</td><td className="pre">{it.description}</td><td className="num">{money(it.qty)}</td><td className="num">{money(it.rate)}</td><td className="num">{money(it.amount)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="invoice__totals">
        <div><span>Sub Total</span><span>{money(inv.subtotal)}</span></div>
        <div className="is-strong"><span>Total</span><span>{inv.currency}{money(inv.total)}</span></div>
        {Number(inv.amount_paid) > 0 && <div><span>Payment Made</span><span className="invoice__paid">(-) {money(inv.amount_paid)}</span></div>}
        <div className="invoice__balance"><span>Balance Due</span><span>{inv.currency}{money(balance(inv))}</span></div>
      </div>

      {payments.length > 0 && (
        <section className="invoice__block">
          <h3>Payments received</h3>
          {payments.map((p) => <p key={p.id} className="small muted">{fmtDayYear(p.paid_on)} · {inv.currency}{money(p.amount)}{p.note ? ` · ${p.note}` : ''}</p>)}
        </section>
      )}
      {inv.notes && <section className="invoice__block"><h3>Notes</h3><p className="pre small">{inv.notes}</p></section>}
      <section className="invoice__block invoice__bank">
        {[s.bank_name, s.bank_account_number, s.bank_account_name].filter(Boolean).map((l) => <span key={l}>{l}</span>)}
      </section>
      {inv.conditions && <section className="invoice__block"><h3>Terms &amp; Conditions</h3><p className="pre small">{inv.conditions}</p></section>}
    </article>
  );
}
