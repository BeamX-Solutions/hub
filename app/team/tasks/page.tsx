import Link from 'next/link';
import { AutoSubmitSelect, QuickForm, SubmitButton } from '@/components/forms';
import { Avatar, DueDate, PageHead, PriorityBadge } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { TASK_STATUSES, taskStatusLabel } from '@/lib/labels';
import { planOptions } from '@/lib/milestones';
import { listTasks, type TaskFilter } from '@/lib/tasks';
import { listStaff } from '@/lib/users';
import { moveTask, takeTask } from './actions';

export const metadata = { title: 'Tasks' };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string; client?: string; project?: string; done?: string }> }) {
  const me = await staffPage();
  const { who = 'all', client = 'all', project = 'all', done } = await searchParams;
  // Finished tasks: the last 14 days, or 90 with "Show older" under the Done column.
  const doneDays = done === '90' ? 90 : 14;
  const filter: TaskFilter = { doneDays };
  if (who === 'mine') filter.assigneeId = me.id;
  else if (who === 'none') filter.assigneeId = 'none';
  else if (/^\d+$/.test(who)) filter.assigneeId = Number(who);
  if (client === 'internal') filter.clientId = 'internal';
  else if (/^\d+$/.test(client)) filter.clientId = Number(client);
  if (/^\d+$/.test(project)) filter.projectId = Number(project);

  const [tasks, staff, clients, plans] = await Promise.all([listTasks(filter), listStaff(), clientOptions(), planOptions()]);
  const filters = { ...(who !== 'all' && { who }), ...(client !== 'all' && { client }), ...(project !== 'all' && { project }) };
  const query = new URLSearchParams(filters).toString();
  const doneHref = (days: number) => {
    const q = new URLSearchParams({ ...filters, ...(days !== 14 && { done: String(days) }) }).toString();
    return `/team/tasks${q ? `?${q}` : ''}`;
  };
  // Only the chosen client's projects when a client is chosen; BeamX's own for "Internal only".
  const projects = plans.filter((p) => client === 'internal' ? p.client_id === null : !/^\d+$/.test(client) || p.client_id === Number(client));

  return (
    <>
      <PageHead title="Tasks" sub="Client work, internal jobs and the backlog. Finished tasks show for 14 days; “Show older” under Done goes back 90.">
        <Link href="/team/tasks/recurring" className="btn btn--ghost">Recurring</Link>
        <Link href={`/team/tasks/new${/^\d+$/.test(project) ? `?project=${project}` : client !== 'all' && client !== 'internal' ? `?client=${client}` : ''}`} className="btn">New task</Link>
      </PageHead>

      <form className="filters" method="get">
        <label htmlFor="who" className="small muted">Showing</label>
        <AutoSubmitSelect id="who" name="who" defaultValue={who}>
          <option value="all">Everyone&apos;s tasks</option>
          <option value="mine">My tasks</option>
          <option value="none">Unassigned</option>
          {staff.filter((s) => s.active && s.id !== me.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </AutoSubmitSelect>
        <label htmlFor="client" className="small muted">for</label>
        <AutoSubmitSelect id="client" name="client" defaultValue={client}>
          <option value="all">All clients and internal</option>
          <option value="internal">Internal only</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </AutoSubmitSelect>
        {projects.length > 0 && <>
          <label htmlFor="project" className="small muted">in</label>
          <AutoSubmitSelect id="project" name="project" defaultValue={project}>
            <option value="all">Any project</option>
            {projects.map((p) => <option key={p.project_id} value={p.project_id}>{client === 'all' ? `${p.client_name ?? 'BeamX'} · ` : ''}{p.project_name}</option>)}
          </AutoSubmitSelect>
        </>}
        {doneDays !== 14 && <input type="hidden" name="done" value={doneDays} />}
        <noscript><button className="btn btn--ghost btn--sm">Apply</button></noscript>
        {query && <Link href="/team/tasks" className="small">Clear</Link>}
      </form>

      <div className="board">
        {TASK_STATUSES.map((status) => {
          const col = tasks.filter((t) => t.status === status);
          return (
            <section key={status} className="column" aria-label={taskStatusLabel[status]}>
              <div className="column__head">{taskStatusLabel[status]} <span>{col.length}</span></div>
              {col.length === 0 && <div className="column__empty">No tasks</div>}
              {status === 'done' && (
                <div className="column__more small muted">
                  Finished in the last {doneDays} days ·{' '}
                  {doneDays === 14 ? <Link href={doneHref(90)}>Show older</Link> : <Link href={doneHref(14)}>Show the last 14 days</Link>}
                </div>
              )}
              {col.map((t) => (
                <article key={t.id} className="task-card">
                  <div>
                    <Link href={`/team/tasks/${t.id}`} className="task-card__title">{t.title}</Link>
                    <div className="small faint" style={{ marginTop: 4 }}>
                      {t.client_name ?? 'Internal'}
                      {t.project_id && <> · <Link href={`/team/projects/${t.project_id}`}>{t.project_name}</Link>{t.milestone_name && <> → {t.milestone_name}</>}</>}
                      {t.request_id && <> · <Link href={`/team/requests/${t.request_id}`}>request</Link></>}
                    </div>
                  </div>
                  <div className="task-card__row">
                    <PriorityBadge priority={t.priority} showNormal />
                    {t.due_on && <DueDate due={t.due_on} done={t.status === 'done'} />}
                  </div>
                  <div className="task-card__row">
                    <QuickForm action={moveTask}>
                      <input type="hidden" name="id" value={t.id} />
                      <AutoSubmitSelect name="status" defaultValue={t.status} className="select-sm" aria-label={`Move "${t.title}"`}>
                        {TASK_STATUSES.map((st) => <option key={st} value={st}>{taskStatusLabel[st]}</option>)}
                      </AutoSubmitSelect>
                    </QuickForm>
                    {t.assignee_names.length ? <span className="avatars">{t.assignee_names.map((n) => <Avatar key={n} name={n} />)}</span> : (
                      <QuickForm action={takeTask}>
                        <input type="hidden" name="id" value={t.id} />
                        <SubmitButton className="btn btn--ghost btn--sm">Take it</SubmitButton>
                      </QuickForm>
                    )}
                  </div>
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
