import { ActionForm, SubmitButton } from '@/components/forms';
import type { Monitor } from '@/lib/uptime';
import { saveMonitor } from './actions';

export function MonitorForm({ monitor, clients, projects, defaultClientId }: {
  monitor?: Monitor;
  clients: { id: number; name: string }[];
  projects: { id: number; client_id: number | null; name: string }[];
  defaultClientId?: number | null;
}) {
  const m = monitor;
  return (
    <ActionForm action={saveMonitor} reset={false}>
      {m && <input type="hidden" name="id" value={m.id} />}
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Whose site is it?</label>
          <select id="clientId" name="clientId" defaultValue={m ? (m.client_id ?? '') : (defaultClientId ?? '')}>
            <option value="">BeamX (our own)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="projectId">Project</label>
          <select id="projectId" name="projectId" defaultValue={m?.project_id ?? ''}>
            <option value="">No specific project</option>
            {projects.some((p) => p.client_id === null) && (
              <optgroup label="BeamX (our own)">{projects.filter((p) => p.client_id === null).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            )}
            {clients.map((c) => {
              const own = projects.filter((p) => p.client_id === c.id);
              return own.length ? <optgroup key={c.id} label={c.name}>{own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup> : null;
            })}
          </select>
        </div>
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" name="name" required maxLength={120} defaultValue={m?.name} placeholder="e.g. Acme website" />
        </div>
        <div className="field">
          <label htmlFor="url">Address to check</label>
          <input id="url" name="url" required maxLength={500} defaultValue={m?.url} placeholder="https://acmeltd.ng" inputMode="url" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="keyword">Word that should be on the page (optional)</label>
        <input id="keyword" name="keyword" maxLength={120} defaultValue={m?.keyword ?? ''} placeholder="e.g. Acme Ltd" />
        <span className="hint">Catches a broken page that still loads, like a blank page or a database error. Leave empty to only check that the site answers.</span>
      </div>
      <label className="check"><input type="checkbox" name="visibleToClient" defaultChecked={m?.visible_to_client ?? true} /> Show its status in the client&rsquo;s portal and monthly report</label>
      <div><SubmitButton pending="Saving…">{m ? 'Save changes' : 'Start monitoring'}</SubmitButton></div>
    </ActionForm>
  );
}
