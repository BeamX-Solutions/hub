import { ActionForm, SubmitButton } from '@/components/forms';
import { DUE_OPTIONS, MAX_PLAN_ITEMS, PLAN_FREQUENCIES, dayStr, planFrequencyLabel, termsFor, type Plan, type PlanItem } from '@/lib/plans';
import { savePlan } from './actions';

export function PlanForm({ plan, items = [], clients, today, defaultClientId }: {
  plan?: Plan; items?: PlanItem[]; clients: { id: number; name: string }[]; today: string; defaultClientId?: number | null;
}) {
  const p = plan;
  const shown = Math.max(2, items.length + 1);
  const row = (i: number) => {
    const it = items[i];
    return (
      <tr key={i}>
        <td className="faint">{i + 1}</td>
        <td><textarea name={`desc_${i}`} rows={1} defaultValue={it?.description ?? ''} placeholder={i === 0 ? 'e.g. Website care plan, {period}' : ''} aria-label={`Line ${i + 1} description`} /></td>
        <td><input name={`qty_${i}`} inputMode="decimal" defaultValue={it ? Number(it.qty) : ''} placeholder={i === 0 ? '1' : ''} aria-label={`Line ${i + 1} quantity`} /></td>
        <td><input name={`rate_${i}`} inputMode="decimal" defaultValue={it ? Number(it.rate) : ''} placeholder={i === 0 ? '50000' : ''} aria-label={`Line ${i + 1} price`} /></td>
      </tr>
    );
  };
  return (
    <ActionForm action={savePlan} reset={false}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Client</label>
          <select id="clientId" name="clientId" required defaultValue={p?.client_id ?? defaultClientId ?? ''}>
            <option value="" disabled>Choose a client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="name">Plan name</label>
          <input id="name" name="name" required maxLength={120} defaultValue={p?.name} placeholder="e.g. Website care plan" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="includes">What it includes (the client sees this)</label>
        <textarea id="includes" name="includes" rows={4} defaultValue={p?.includes ?? ''}
          placeholder={'e.g.\nHosting and SSL\nMonthly backups and updates\nUp to 3 small changes a month\nUptime monitoring'} />
      </div>
      <div className="fields3">
        <div className="field">
          <label htmlFor="frequency">Bill</label>
          <select id="frequency" name="frequency" defaultValue={p?.frequency ?? 'monthly'}>
            {PLAN_FREQUENCIES.map((f) => <option key={f} value={f}>{planFrequencyLabel[f]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nextIssue">Next invoice date</label>
          <input id="nextIssue" name="nextIssue" type="date" required defaultValue={p ? dayStr(p.next_issue) : today} />
          <span className="hint">Today or earlier makes the invoice as soon as you save.</span>
        </div>
        <div className="field">
          <label htmlFor="dueDays">Payment due</label>
          <select id="dueDays" name="dueDays" defaultValue={p?.due_days ?? 0}>
            {DUE_OPTIONS.map((d) => <option key={d} value={d}>{d === 0 ? 'On receipt' : `${d} days after (${termsFor(d)})`}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <span className="label">What each invoice bills</span>
        <table className="items-form">
          <thead><tr><th>#</th><th>Item &amp; description</th><th>Qty</th><th>Price (NGN)</th></tr></thead>
          <tbody>{Array.from({ length: shown }, (_, i) => row(i))}</tbody>
        </table>
        {shown < MAX_PLAN_ITEMS && (
          <details className="disclosure">
            <summary className="small"><span className="btn btn--link">More lines</span></summary>
            <table className="items-form"><tbody>{Array.from({ length: MAX_PLAN_ITEMS - shown }, (_, i) => row(shown + i))}</tbody></table>
          </details>
        )}
        <span className="hint">Write <code>{'{period}'}</code> in a line and each invoice shows the period it covers, e.g. &ldquo;December 2026&rdquo;.</span>
      </div>
      <div className="field">
        <label htmlFor="notes">Invoice notes</label>
        <textarea id="notes" name="notes" rows={2} defaultValue={p?.notes ?? ''} placeholder="Leave empty to use the notes from Settings." />
      </div>
      <label className="check"><input type="checkbox" name="autoSend" defaultChecked={p?.auto_send ?? false} /> Send each invoice automatically (otherwise the team gets a draft to check and send)</label>
      <label className="check"><input type="checkbox" name="visibleToClient" defaultChecked={p?.visible_to_client ?? true} /> Show the plan in the client&rsquo;s portal</label>
      <div><SubmitButton pending="Saving…">{p ? 'Save changes' : 'Create plan'}</SubmitButton></div>
    </ActionForm>
  );
}
