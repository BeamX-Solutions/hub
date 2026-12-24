import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, QuickForm, SubmitButton } from '@/components/forms';
import { Avatar, DueDate, Empty, PageHead, TaskStatusBadge } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions, getClient, getProject } from '@/lib/clients';
import { dayISO, fmtDayYear, todayISO } from '@/lib/format';
import { listMilestones, milestoneState, milestoneStateLabel, readyToClose, type Milestone, type MilestoneState } from '@/lib/milestones';
import { listTemplates } from '@/lib/plan-templates';
import { tasksForProject, type Task } from '@/lib/tasks';
import { updateProjectAction } from '../../clients/actions';
import { ProjectFields } from '../ProjectFields';
import {
  applyTemplateAction, createMilestoneAction, deleteMilestoneAction, moveMilestoneAction, saveTemplateAction, setMilestoneDoneAction,
  updateMilestoneAction,
} from '../actions';

const stateTone: Record<MilestoneState, string> = { done: 'green', in_progress: 'amber', not_started: 'grey' };

/** forClient: false on BeamX's own projects, which no client sees. */
function MilestoneFields({ m, forClient }: { m?: Milestone; forClient: boolean }) {
  const id = (k: string) => `${k}-${m?.id ?? 'new'}`;
  return (
    <>
      <div className="fields2">
        <div className="field">
          <label htmlFor={id('m-name')}>Milestone</label>
          <input id={id('m-name')} name="name" required maxLength={80} defaultValue={m?.name} placeholder="e.g. Design" />
        </div>
        <div className="field">
          <label htmlFor={id('m-due')}>Target date</label>
          <input id={id('m-due')} name="dueOn" type="date" defaultValue={m?.due_on ? dayISO(m.due_on) : ''} />
        </div>
      </div>
      <div className="field">
        <label htmlFor={id('m-desc')}>What it covers (optional)</label>
        <textarea id={id('m-desc')} name="description" rows={2} maxLength={1000} defaultValue={m?.description}
          placeholder="e.g. Homepage and product page designs, signed off by the client" />
      </div>
      {forClient ? (
        <label className="check small">
          <input type="checkbox" name="showToClient" defaultChecked={m?.show_to_client ?? true} />
          Show to the client (name, description and dates in their portal; never the tasks)
        </label>
      ) : (
        // Kept as it is, so a template saved from this plan behaves normally on a client's project.
        (m?.show_to_client ?? true) && <input type="hidden" name="showToClient" value="on" />
      )}
    </>
  );
}

function TaskRows({ tasks }: { tasks: Task[] }) {
  return (
    <ul className="plan-tasks">
      {tasks.map((t) => (
        <li key={t.id} className={t.status === 'done' ? 'is-done' : undefined}>
          <Link href={`/team/tasks/${t.id}`} className="grow">{t.title}</Link>
          {t.due_on && <DueDate due={t.due_on} done={t.status === 'done'} />}
          {t.assignee_names.length > 0 && <span className="avatars">{t.assignee_names.map((n) => <Avatar key={n} name={n} />)}</span>}
          <TaskStatusBadge status={t.status} />
        </li>
      ))}
    </ul>
  );
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await staffPage();
  const id = Number((await params).id);
  const project = Number.isInteger(id) ? await getProject(id) : null;
  if (!project) notFound();
  const [client, milestones, tasks, templates, clients] = await Promise.all([
    project.client_id ? getClient(project.client_id) : null, listMilestones(id), tasksForProject(id), listTemplates(),
    me.isAdmin ? clientOptions() : [],
  ]);
  // The picker keeps the current client even if it has since been archived.
  const owners = client && !clients.some((c) => c.id === client.id) ? [...clients, { id: client.id, name: client.name }] : clients;
  if (project.client_id && !client) notFound();

  const loose = tasks.filter((t) => !t.milestone_id);
  const milestonesDone = milestones.filter((m) => m.completed_at).length;
  const tasksDone = tasks.filter((t) => t.status === 'done').length;
  const newTask = (milestoneId?: number) => `/team/tasks/new?project=${project.id}${milestoneId ? `&milestone=${milestoneId}` : ''}`;
  const details = [
    project.url && <a key="u" href={project.url} target="_blank" rel="noreferrer">{project.url.replace(/^https?:\/\//, '')}</a>,
    project.hosting && <span key="h">{project.hosting}</span>,
    project.repo_url && <a key="r" href={project.repo_url} target="_blank" rel="noreferrer">repo</a>,
  ].filter(Boolean);

  return (
    <>
      <PageHead
        title={project.name}
        crumbs={<><Link href="/team/projects">Projects</Link> / {client ? <Link href={`/team/clients/${client.id}`}>{client.name}</Link> : 'BeamX (our own)'}</>}
        sub={details.length ? <span className="dot-list">{details}</span> : 'Project'}
      >
        {project.status === 'archived' && <span className="badge">Archived</span>}
        <Link href={newTask()} className="btn">New task</Link>
      </PageHead>

      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head">
              <h2>Plan</h2>
              {milestones.length > 0 && (
                <span className="small muted">{milestonesDone} of {milestones.length} milestones done · {tasksDone} of {tasks.length} tasks done</span>
              )}
            </div>
            {milestones.length === 0 ? (
              <Empty>No plan yet. Add the stages of this project, such as Discovery, Design, Build and Launch, then put tasks under each.</Empty>
            ) : (
              <ol className="plan">
                {milestones.map((m, i) => {
                  const state = milestoneState(m);
                  const mine = tasks.filter((t) => t.milestone_id === m.id);
                  const pct = m.tasks_total ? Math.round((m.tasks_done / m.tasks_total) * 100) : 0;
                  return (
                    <li key={m.id} className={`plan__item plan__item--${state}`} id={`milestone-${m.id}`}>
                      <div className="plan__head">
                        <span className="plan__n" aria-hidden="true">{i + 1}</span>
                        <div className="grow">
                          <div className="row">
                            <strong>{m.name}</strong>
                            <span className={`badge badge--${stateTone[state]}`}>{milestoneStateLabel[state]}</span>
                            {client && !m.show_to_client && <span className="badge badge--plain" title="Not shown in the client's portal">Team only</span>}
                            {m.due_on && <DueDate due={m.due_on} done={state === 'done'} />}
                          </div>
                          {m.description && <p className="small muted pre" style={{ marginTop: 4 }}>{m.description}</p>}
                          {m.completed_at && <p className="small faint" style={{ marginTop: 2 }}>Marked done by {m.completer_name ?? 'a former user'} on {fmtDayYear(m.completed_at)}</p>}
                        </div>
                        <div className="plan__progress" title={`${m.tasks_done} of ${m.tasks_total} tasks done`}>
                          <span className="small muted nowrap">{m.tasks_done} of {m.tasks_total} tasks</span>
                          <span className="meter" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
                        </div>
                      </div>

                      {readyToClose(m) && <p className="plan__ready small">All its tasks are done. Mark this milestone done?</p>}

                      {mine.length > 0 && <TaskRows tasks={mine} />}

                      <div className="plan__actions">
                        <Link href={newTask(m.id)} className="btn btn--ghost btn--sm">Add a task</Link>
                        {/* Always here, so its message survives the page changing after it is used. */}
                        <ActionForm action={setMilestoneDoneAction} className="inline-form" reset={false}>
                          <input type="hidden" name="id" value={m.id} />
                          <input type="hidden" name="done" value={m.completed_at ? '0' : '1'} />
                          <SubmitButton className={`btn btn--sm${readyToClose(m) ? '' : ' btn--ghost'}`} pending="Saving…">{m.completed_at ? 'Reopen' : 'Mark done'}</SubmitButton>
                          {client && !m.completed_at && m.show_to_client && (
                            <label className="check small"><input type="checkbox" name="notify" /> Email {client.name}</label>
                          )}
                        </ActionForm>
                        <QuickForm action={moveMilestoneAction} className="inline-form">
                          <input type="hidden" name="id" value={m.id} />
                          <button className="btn btn--ghost btn--sm" name="dir" value="up" disabled={i === 0} aria-label={`Move ${m.name} up`} title="Move up">↑</button>
                          <button className="btn btn--ghost btn--sm" name="dir" value="down" disabled={i === milestones.length - 1} aria-label={`Move ${m.name} down`} title="Move down">↓</button>
                        </QuickForm>
                        <details className="disclosure plan__edit">
                          <summary className="small"><span className="btn btn--link">Edit</span></summary>
                          <ActionForm action={updateMilestoneAction} reset={false}>
                            <input type="hidden" name="id" value={m.id} />
                            <MilestoneFields m={m} forClient={!!client} />
                            <div><SubmitButton className="btn btn--sm" pending="Saving…">Save milestone</SubmitButton></div>
                          </ActionForm>
                          <ActionForm action={deleteMilestoneAction} reset={false}>
                            <input type="hidden" name="id" value={m.id} />
                            <div><ConfirmButton confirm={mine.length ? 'Delete this milestone? Its tasks stay on the project.' : 'Delete this milestone?'}>Delete milestone</ConfirmButton></div>
                          </ActionForm>
                        </details>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="card__body plan__footer">
              <details className="disclosure" open={milestones.length === 0 && templates.length === 0}>
                <summary><span className="btn btn--ghost btn--sm">Add a milestone</span></summary>
                <ActionForm action={createMilestoneAction}>
                  <input type="hidden" name="projectId" value={project.id} />
                  <MilestoneFields forClient={!!client} />
                  <div><SubmitButton className="btn btn--sm" pending="Adding…">Add milestone</SubmitButton></div>
                </ActionForm>
              </details>
              {templates.length > 0 && (
                <details className="disclosure" open={milestones.length === 0}>
                  <summary><span className="btn btn--ghost btn--sm">Start from a template</span></summary>
                  <ActionForm action={applyTemplateAction}>
                    <input type="hidden" name="projectId" value={project.id} />
                    <div className="fields2">
                      <div className="field">
                        <label htmlFor="tpl">Template</label>
                        <select id="tpl" name="templateId" required defaultValue="">
                          <option value="" disabled>Choose…</option>
                          {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.milestones} milestones, {t.tasks} tasks)</option>)}
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="tpl-start">Start date</label>
                        <input id="tpl-start" name="startOn" type="date" defaultValue={todayISO()} />
                        <span className="hint">Target dates are counted from here. Leave empty for none.</span>
                      </div>
                    </div>
                    <p className="hint">{milestones.length ? 'Its milestones go after the ones already here. ' : ''}Its tasks go in the backlog, unassigned.</p>
                    <div><SubmitButton className="btn btn--sm" pending="Adding…">Use template</SubmitButton></div>
                  </ActionForm>
                </details>
              )}
              {milestones.length > 0 && (
                <details className="disclosure">
                  <summary><span className="btn btn--ghost btn--sm">Save as template</span></summary>
                  <ActionForm action={saveTemplateAction}>
                    <input type="hidden" name="projectId" value={project.id} />
                    <div className="fields2">
                      <div className="field">
                        <label htmlFor="tpl-name">Template name</label>
                        <input id="tpl-name" name="name" maxLength={80} placeholder="e.g. Website build" />
                      </div>
                      {templates.length > 0 && (
                        <div className="field">
                          <label htmlFor="tpl-replace">Save as</label>
                          <select id="tpl-replace" name="replaceId" defaultValue="">
                            <option value="">A new template</option>
                            {templates.map((t) => <option key={t.id} value={t.id}>Replace “{t.name}”</option>)}
                          </select>
                        </div>
                      )}
                    </div>
                    <p className="hint">Saves the milestones, their task titles and how far apart their target dates are. Who&apos;s assigned and what&apos;s done aren&apos;t saved.</p>
                    <div><SubmitButton className="btn btn--sm" pending="Saving…">Save template</SubmitButton></div>
                  </ActionForm>
                </details>
              )}
              <Link href="/team/projects/templates" className="small plan__templates">Templates</Link>
            </div>
          </div>

          <div className="card">
            <div className="card__head"><h2>Other tasks</h2><Link href={newTask()} className="small">New task</Link></div>
            {loose.length === 0
              ? <Empty>{milestones.length ? 'Every task on this project is under a milestone.' : 'No tasks on this project yet.'}</Empty>
              : <TaskRows tasks={loose} />}
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Details</h2></div>
            <div className="card__body">
              {project.notes
                ? <><p className="small pre">{project.notes}</p><p className="hint" style={{ marginTop: 8 }}>Notes are for the team only.</p></>
                : <p className="small muted">No notes.{me.isAdmin && <> Add how it&apos;s hosted and deployed.</>}</p>}
              {me.isAdmin && (
              <details className="disclosure" style={{ marginTop: 12 }}>
                <summary><span className="btn btn--ghost btn--sm">Edit details</span></summary>
                <ActionForm action={updateProjectAction} reset={false}>
                  <input type="hidden" name="id" value={project.id} />
                  <div className="field">
                    <label htmlFor={`owner-${project.id}`}>Who is it for?</label>
                    <select id={`owner-${project.id}`} name="clientId" defaultValue={project.client_id ?? ''}>
                      <option value="">BeamX (our own)</option>
                      {owners.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <span className="hint">Moving it takes its tasks along. Requests, logins and other items of the old client stay with that client.</span>
                  </div>
                  <ProjectFields p={project} />
                  <div className="row">
                    <select name="status" defaultValue={project.status} className="select-sm" aria-label="Project status">
                      <option value="active">Active</option>
                      <option value="archived">Archived</option>
                    </select>
                    <SubmitButton className="btn btn--sm">Save project</SubmitButton>
                  </div>
                </ActionForm>
              </details>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
