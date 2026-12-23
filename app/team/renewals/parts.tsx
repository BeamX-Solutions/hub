import { ActionForm, SubmitButton } from '@/components/forms';
import { KINDS, kindLabel, type Renewal } from '@/lib/renewals';
import { renewNow, saveRenewal } from './actions';

export { ExpiryBadge } from '@/components/ExpiryBadge';

const plusYear = (d: Date) => {
  const n = new Date(d);
  n.setUTCFullYear(n.getUTCFullYear() + 1);
  return n.toISOString().slice(0, 10);
};

/** Date picker pre-filled a year after the current expiry, and a "Mark renewed" button. */
export function RenewForm({ r, compact = false }: { r: Renewal; compact?: boolean }) {
  return (
    <ActionForm action={renewNow} reset={false} className={compact ? 'renew-form renew-form--compact' : 'renew-form'}>
      <input type="hidden" name="id" value={r.id} />
      <label className={compact ? 'sr-only' : 'small muted'} htmlFor={`renew-${r.id}`}>Renewed until</label>
      <input id={`renew-${r.id}`} name="newExpiry" type="date" defaultValue={plusYear(r.expires_on)} required />
      <SubmitButton className="btn btn--ghost btn--sm" pending="Saving…"
        confirm={`Mark ${r.name} renewed until the date shown?${r.client_id && r.visible_to_client ? ' Their work log will show it.' : ''}`}>Mark renewed</SubmitButton>
    </ActionForm>
  );
}

export function RenewalForm({ renewal, clients, projects, defaultClientId }: {
  renewal?: Renewal;
  clients: { id: number; name: string }[];
  projects: { id: number; client_id: number | null; name: string }[];
  defaultClientId?: number | null;
}) {
  const r = renewal;
  return (
    <ActionForm action={saveRenewal} reset={false}>
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Whose is it?</label>
          <select id="clientId" name="clientId" defaultValue={r ? (r.client_id ?? '') : (defaultClientId ?? '')}>
            <option value="">BeamX (our own)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="projectId">Project</label>
          <select id="projectId" name="projectId" defaultValue={r?.project_id ?? ''}>
            <option value="">No specific project</option>
            {projects.some((p) => p.client_id === null) && (
              <optgroup label="BeamX (our own)">{projects.filter((p) => p.client_id === null).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            )}
            {clients.map((c) => {
              const own = projects.filter((p) => p.client_id === c.id);
              return own.length ? (
                <optgroup key={c.id} label={c.name}>{own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
              ) : null;
            })}
          </select>
        </div>
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="kind">What is it?</label>
          <select id="kind" name="kind" defaultValue={r?.kind ?? 'domain'}>
            {KINDS.map((k) => <option key={k} value={k}>{kindLabel[k]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required maxLength={160} defaultValue={r?.name} placeholder="e.g. acmeltd.ng" />
        </div>
      </div>
      <div className="fields3">
        <div className="field">
          <label htmlFor="expiresOn">Expires on</label>
          <input id="expiresOn" name="expiresOn" type="date" required defaultValue={r ? r.expires_on.toISOString().slice(0, 10) : ''} />
        </div>
        <div className="field">
          <label htmlFor="provider">Provider</label>
          <input id="provider" name="provider" maxLength={120} defaultValue={r?.provider ?? ''} placeholder="e.g. Truehost" />
        </div>
        <div className="field">
          <label htmlFor="cost">Cost per renewal</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <select name="currency" defaultValue={r?.currency ?? 'NGN'} aria-label="Currency" style={{ width: 84 }}>
              {['NGN', 'USD', 'GBP', 'EUR'].map((c) => <option key={c}>{c}</option>)}
            </select>
            <input id="cost" name="cost" inputMode="decimal" defaultValue={r?.cost ?? ''} placeholder="15000" />
          </div>
        </div>
      </div>
      <div className="field">
        <label htmlFor="notes">Notes (team only)</label>
        <textarea id="notes" name="notes" rows={2} maxLength={2000} defaultValue={r?.notes ?? ''} placeholder="Who pays, renewal steps, which card it's on…" />
      </div>
      <label className="check"><input type="checkbox" name="autoRenew" defaultChecked={r?.auto_renew ?? false} /> Renews automatically</label>
      <label className="check"><input type="checkbox" name="visibleToClient" defaultChecked={r?.visible_to_client ?? true} /> Show it in the client&rsquo;s portal (not for BeamX&rsquo;s own)</label>
      <div><SubmitButton pending="Saving…">{r ? 'Save changes' : 'Add renewal'}</SubmitButton></div>
    </ActionForm>
  );
}
