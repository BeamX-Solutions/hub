import { ActionForm, SubmitButton } from '@/components/forms';
import { todayISO } from '@/lib/format';
import type { TemplateSummary } from '@/lib/plan-templates';
import { createProjectAction } from '../clients/actions';
import { ProjectFields } from './ProjectFields';

/**
 * The add-project form, for admins only (createProjectAction checks). On a client's page the client is fixed
 * (`clientId`); on Add project it is chosen from `clients`, "BeamX (our own)" first. With `open` (always without a
 * fixed client) saving opens the new project.
 */
export function NewProjectForm({ templates, clientId, clients, open = !clientId }: {
  templates: TemplateSummary[];
  clientId?: number;
  clients?: { id: number; name: string }[];
  open?: boolean;
}) {
  return (
    <ActionForm action={createProjectAction}>
      {open && <input type="hidden" name="open" value="1" />}
      {clientId ? <input type="hidden" name="clientId" value={clientId} /> : (
        <>
          <div className="field">
            <label htmlFor="new-project-client">Who is it for?</label>
            <select id="new-project-client" name="clientId" defaultValue="">
              <option value="">BeamX (our own)</option>
              {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <span className="hint">BeamX&apos;s own projects, like our website, are internal: no client sees them.</span>
          </div>
        </>
      )}
      <ProjectFields />
      {templates.length > 0 && (
        <div className="fields2">
          <div className="field">
            <label htmlFor="new-tpl">Plan</label>
            <select id="new-tpl" name="templateId" defaultValue="">
              <option value="">No plan yet</option>
              {templates.map((t) => <option key={t.id} value={t.id}>Start from “{t.name}”</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="new-tpl-start">Start date</label>
            <input id="new-tpl-start" name="startOn" type="date" defaultValue={todayISO()} />
          </div>
        </div>
      )}
      <div><SubmitButton className="btn btn--sm" pending="Adding…">Add project</SubmitButton></div>
    </ActionForm>
  );
}
