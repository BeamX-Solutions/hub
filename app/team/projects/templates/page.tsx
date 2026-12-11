import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDayYear } from '@/lib/format';
import { getTemplate, listTemplates } from '@/lib/plan-templates';
import { deleteTemplateAction, renameTemplateAction } from '../actions';

export const metadata = { title: 'Plan templates' };

const after = (days: number | null) => days == null ? 'No target date' : days === 0 ? 'On the start date' : `${days} day${days === 1 ? '' : 's'} after the start`;

export default async function TemplatesPage() {
  await staffPage();
  const summaries = await listTemplates();
  const templates = await Promise.all(summaries.map(async (s) => ({ ...s, full: await getTemplate(s.id) })));

  return (
    <div className="narrow-form">
      <PageHead title="Plan templates" sub="Plans saved from a project, to start new projects from. Make one with “Save as template” on any project's plan." />
      {templates.length === 0 ? (
        <div className="card"><Empty>No templates yet. Open a project, build its plan, then choose “Save as template”.</Empty></div>
      ) : templates.map((t) => (
        <div key={t.id} className="card" style={{ marginBottom: 16, maxWidth: 820 }}>
          <div className="card__head">
            <h2>{t.name}</h2>
            <span className="small muted">{t.milestones} milestones · {t.tasks} tasks · saved {fmtDayYear(t.updated_at)}{t.creator_name ? ` · made by ${t.creator_name}` : ''}</span>
          </div>
          <ol className="plan">
            {(t.full?.milestones ?? []).map((m, i) => (
              <li key={m.id} className="plan__item">
                <div className="plan__head">
                  <span className="plan__n" aria-hidden="true">{i + 1}</span>
                  <div className="grow">
                    <div className="row"><strong>{m.name}</strong><span className="small faint">{after(m.offset_days)}</span>{!m.show_to_client && <span className="badge badge--plain">Team only</span>}</div>
                    {m.description && <p className="small muted pre" style={{ marginTop: 4 }}>{m.description}</p>}
                  </div>
                </div>
                {m.tasks.length > 0 && <ul className="plan-tasks">{m.tasks.map((k, j) => <li key={j}>{k}</li>)}</ul>}
              </li>
            ))}
          </ol>
          <div className="card__body plan__footer">
            <details className="disclosure">
              <summary><span className="btn btn--ghost btn--sm">Rename</span></summary>
              <ActionForm action={renameTemplateAction} reset={false}>
                <input type="hidden" name="id" value={t.id} />
                <div className="field">
                  <label htmlFor={`tpl-name-${t.id}`}>Name</label>
                  <input id={`tpl-name-${t.id}`} name="name" required maxLength={80} defaultValue={t.name} />
                </div>
                <div><SubmitButton className="btn btn--sm" pending="Saving…">Save name</SubmitButton></div>
              </ActionForm>
            </details>
            <ActionForm action={deleteTemplateAction} className="inline-form" reset={false}>
              <input type="hidden" name="id" value={t.id} />
              <ConfirmButton confirm="Delete this template? Projects started from it keep their plans.">Delete template</ConfirmButton>
            </ActionForm>
          </div>
        </div>
      ))}
    </div>
  );
}
