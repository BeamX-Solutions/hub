import { DocEditor } from '@/components/DocEditor';
import { ActionForm, SubmitButton } from '@/components/forms';
import type { WikiPage } from '@/lib/wiki';
import { saveWikiPage } from './actions';

/** New page or edit. `version` lets the save notice if someone else saved in the meantime. */
export function WikiForm({ page, clients, sections, initial }: {
  page?: WikiPage;
  clients: { id: number; name: string }[];
  sections: string[];
  initial?: { title?: string; section?: string; body?: string; clientId?: number | null };
}) {
  const p = page;
  return (
    <ActionForm action={saveWikiPage} reset={false}>
      {p && <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="version" value={p.version} /></>}
      <div className="field">
        <label htmlFor="title">Title</label>
        <input id="title" name="title" required maxLength={160} defaultValue={p?.title ?? initial?.title ?? ''} placeholder="e.g. How to deploy a WordPress site" />
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="section">Section</label>
          <input id="section" name="section" maxLength={60} list="wiki-sections" defaultValue={p?.section ?? initial?.section ?? ''} placeholder="e.g. Deploys" />
          <datalist id="wiki-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        <div className="field">
          <label htmlFor="clientId">About a client?</label>
          <select id="clientId" name="clientId" defaultValue={p ? (p.client_id ?? '') : (initial?.clientId ?? '')}>
            <option value="">No, general</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="body">Page</label>
        <DocEditor id="body" name="body" rows={22} code label="Page" defaultValue={p?.body ?? initial?.body ?? ''}
          placeholder="Write the page, or paste it from Word or Google Docs." />
        <span className="hint">
          Link to another wiki page by typing its title in double square brackets, like <code>[[How to deploy]]</code>.
          Checklist steps show as numbered steps on the page. Never put passwords here: keep logins in the Vault.
        </span>
      </div>
      <label className="check"><input type="checkbox" name="pinned" defaultChecked={p?.pinned ?? false} /> Pin to the top of the wiki</label>
      <div><SubmitButton pending="Saving…">{p ? 'Save changes' : 'Create page'}</SubmitButton></div>
    </ActionForm>
  );
}
