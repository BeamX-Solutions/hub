import { ActionForm, PasswordInput, SubmitButton } from '@/components/forms';
import { CATEGORIES, categoryLabel, type Credential } from '@/lib/vault';
import { saveCredential } from './actions';

/** Add or edit a login. Stored secrets are never put back into the form: blank means "keep". */
export function CredentialForm({ credential, clients, projects, defaultClientId }: {
  credential?: Credential;
  clients: { id: number; name: string }[];
  projects: { id: number; client_id: number | null; name: string }[];
  defaultClientId?: number | null;
}) {
  const c = credential;
  const editing = !!c;
  return (
    <ActionForm action={saveCredential} reset={false}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Whose account is it?</label>
          <select id="clientId" name="clientId" defaultValue={c ? (c.client_id ?? '') : (defaultClientId ?? '')}>
            <option value="">BeamX (our own account)</option>
            {clients.map((cl) => <option key={cl.id} value={cl.id}>{cl.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="projectId">Project</label>
          <select id="projectId" name="projectId" defaultValue={c?.project_id ?? ''}>
            <option value="">No specific project</option>
            {projects.some((p) => p.client_id === null) && (
              <optgroup label="BeamX (our own)">{projects.filter((p) => p.client_id === null).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            )}
            {clients.map((cl) => {
              const own = projects.filter((p) => p.client_id === cl.id);
              return own.length ? (
                <optgroup key={cl.id} label={cl.name}>
                  {own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </optgroup>
              ) : null;
            })}
          </select>
          <span className="hint">Must belong to the client on the left.</span>
        </div>
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="label">Label</label>
          <input id="label" name="label" required maxLength={120} defaultValue={c?.label} placeholder="e.g. Truehost cPanel" autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="category">Category</label>
          <select id="category" name="category" defaultValue={c?.category ?? 'hosting'}>
            {CATEGORIES.map((k) => <option key={k} value={k}>{categoryLabel[k]}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="url">Login page</label>
        <input id="url" name="url" defaultValue={c?.url ?? ''} placeholder="e.g. cpanel.example.com" autoComplete="off" />
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="vaultUsername">Username or email</label>
          <input id="vaultUsername" name="vaultUsername" maxLength={200} defaultValue={c?.username ?? ''} autoComplete="off" spellCheck={false} />
        </div>
        <div className="field">
          <label htmlFor="vaultPassword">Password</label>
          <PasswordInput
            id="vaultPassword" name="vaultPassword" autoComplete="new-password" required={false}
            placeholder={editing && c.has_password ? 'Leave blank to keep the current one' : ''}
          />
          {editing && c.has_password && (
            <label className="check small"><input type="checkbox" name="removePassword" /> Remove the saved password</label>
          )}
        </div>
      </div>
      <div className="field">
        <label htmlFor="totpSecret">2FA setup key (optional)</label>
        <input
          id="totpSecret" name="totpSecret" autoComplete="off" spellCheck={false} className="mono"
          placeholder={editing && c.has_totp ? 'Leave blank to keep the current key' : 'e.g. JBSW Y3DP EHPK 3PXP, or an otpauth:// link'}
        />
        <span className="hint">For accounts protected by an authenticator app: Hub can then show the current 6-digit code to the team.</span>
        {editing && c.has_totp && <label className="check small"><input type="checkbox" name="removeTotp" /> Remove the saved 2FA key</label>}
      </div>
      <div className="field">
        <label htmlFor="notes">Notes (encrypted)</label>
        <textarea
          id="notes" name="notes" rows={3} maxLength={5000}
          placeholder={editing && c.has_notes ? 'Leave blank to keep the current notes' : 'Security questions, PINs, recovery email, who to call…'}
        />
        {editing && c.has_notes && <label className="check small"><input type="checkbox" name="removeNotes" /> Remove the saved notes</label>}
      </div>
      {!editing && (
        <label className="check small">
          <input type="checkbox" name="restricted" /> Only admins and me can see it (an admin can share it with more people afterwards)
        </label>
      )}
      <div><SubmitButton pending="Saving…">{editing ? 'Save changes' : 'Add login'}</SubmitButton></div>
    </ActionForm>
  );
}
