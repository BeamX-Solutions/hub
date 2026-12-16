import { ActionForm, SubmitButton } from '@/components/forms';
import { MAX_ITEMS, type Invoice, type InvoiceItem } from '@/lib/invoices';
import type { Settings } from '@/lib/settings';
import { saveInvoice } from './actions';

/**
 * Create an invoice, or edit a draft. Rows left empty are ignored; up to MAX_ITEMS lines. "Bill to" is a client, or
 * "Someone not in Hub" with the name, email and address typed below (shown only when that is picked, by CSS).
 */
export function InvoiceForm({ inv, items = [], clients, s, today, defaultClientId }: {
  inv?: Invoice; items?: InvoiceItem[]; clients: { id: number; name: string }[]; s: Settings; today: string; defaultClientId?: number | null;
}) {
  const shown = Math.max(4, items.length + 1);
  const row = (i: number) => {
    const it = items[i];
    return (
      <tr key={i}>
        <td className="faint">{i + 1}</td>
        <td data-label={`Line ${i + 1}`}><textarea name={`desc_${i}`} rows={1} defaultValue={it?.description ?? ''} placeholder={i === 0 ? 'e.g. Customer Bookings Campaign' : ''} aria-label={`Line ${i + 1} description`} /></td>
        <td data-label="Qty"><input name={`qty_${i}`} inputMode="decimal" defaultValue={it ? Number(it.qty) : ''} placeholder={i === 0 ? '1' : ''} aria-label={`Line ${i + 1} quantity`} /></td>
        <td data-label="Rate (NGN)"><input name={`rate_${i}`} inputMode="decimal" defaultValue={it ? Number(it.rate) : ''} placeholder={i === 0 ? '3500000' : ''} aria-label={`Line ${i + 1} rate`} /></td>
      </tr>
    );
  };
  return (
    <ActionForm action={saveInvoice} reset={false} className="form invoice-form">
      {inv && <input type="hidden" name="id" value={inv.id} />}
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Bill to</label>
          <select id="clientId" name="clientId" required defaultValue={inv ? (inv.client_id ?? 'oneoff') : (defaultClientId ?? '')}>
            <option value="" disabled>Choose a client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="oneoff">Someone not in Hub (one-off)…</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="terms">Terms</label>
          <input id="terms" name="terms" maxLength={60} defaultValue={inv?.terms ?? s.invoice_terms} list="terms-list" />
          <datalist id="terms-list"><option value="Due on Receipt" /><option value="Net 7" /><option value="Net 14" /><option value="Net 30" /></datalist>
        </div>
      </div>
      <fieldset className="oneoff-fields">
        <legend>One-off customer</legend>
        <p className="hint" style={{ marginTop: 0 }}>For someone you invoice once. They aren&rsquo;t added to Clients and get no portal login: the invoice is emailed to them with the PDF.</p>
        <div className="fields2">
          <div className="field">
            <label htmlFor="billName">Name</label>
            <input id="billName" name="billName" maxLength={160} defaultValue={inv?.client_id == null ? (inv?.client_name ?? '') : ''} placeholder="Person or business" />
          </div>
          <div className="field">
            <label htmlFor="billEmail">Email</label>
            <input id="billEmail" name="billEmail" type="email" maxLength={200} defaultValue={inv?.client_id == null ? (inv?.client_email ?? '') : ''} placeholder="Where to send it (optional)" />
          </div>
        </div>
        <div className="field">
          <label htmlFor="billAddress">Address (optional)</label>
          <textarea id="billAddress" name="billAddress" rows={3} maxLength={500} defaultValue={inv?.bill_address ?? ''} placeholder="Printed under their name on the invoice" />
        </div>
      </fieldset>

      <div className="fields2">
        <div className="field">
          <label htmlFor="issuedOn">Invoice date</label>
          <input id="issuedOn" name="issuedOn" type="date" required defaultValue={inv ? inv.issued_on.toISOString().slice(0, 10) : today} />
        </div>
        <div className="field">
          <label htmlFor="dueOn">Due date</label>
          <input id="dueOn" name="dueOn" type="date" required defaultValue={inv ? inv.due_on.toISOString().slice(0, 10) : today} />
        </div>
      </div>

      <div className="field">
        <span className="label">Items</span>
        <table className="items-form">
          <thead><tr><th>#</th><th>Item &amp; description</th><th>Qty</th><th>Rate (NGN)</th></tr></thead>
          <tbody>{Array.from({ length: shown }, (_, i) => row(i))}</tbody>
        </table>
        {shown < MAX_ITEMS && (
          <details className="disclosure">
            <summary className="small"><span className="btn btn--link">More lines</span></summary>
            <table className="items-form"><tbody>{Array.from({ length: MAX_ITEMS - shown }, (_, i) => row(shown + i))}</tbody></table>
          </details>
        )}
        <span className="hint">Amounts are worked out on save (quantity × rate). Leave unused rows empty.</span>
      </div>

      <div className="field">
        <label htmlFor="notes">Notes</label>
        <textarea id="notes" name="notes" rows={3} defaultValue={inv ? (inv.notes ?? '') : s.invoice_notes} />
        <span className="hint">The bank details from Settings are printed under the notes.</span>
      </div>
      <div className="field">
        <label htmlFor="conditions">Terms &amp; conditions</label>
        <textarea id="conditions" name="conditions" rows={2} defaultValue={inv ? (inv.conditions ?? '') : s.invoice_conditions} />
      </div>
      <div><SubmitButton pending="Saving…">{inv ? 'Save draft' : 'Create draft'}</SubmitButton></div>
    </ActionForm>
  );
}
