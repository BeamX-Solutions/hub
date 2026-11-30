import Link from 'next/link';
import { AutoSubmitSelect, QuickForm, SubmitButton } from '@/components/forms';
import { Avatar, DueDate, PageHead, PriorityBadge } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { TASK_STATUSES, taskStatusLabel } from '@/lib/labels';
import { listTasks, type TaskFilter } from '@/lib/tasks';
import { listStaff } from '@/lib/users';
import { moveTask, takeTask } from './actions';

export const metadata = { title: 'Tasks' };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ who?: string; client?: string }> }) {
  const me = await staffPage();
  const { who = 'all', client = 'all' } = await searchParams;
  const filter: TaskFilter = {};
  if (who === 'mine') filter.assigneeId = me.id;
  else if (who === 'none') filter.assigneeId = 'none';
  else if (/^\d+$/.test(who)) filter.assigneeId = Number(who);
  if (client === 'internal') filter.clientId = 'internal';
  else if (/^\d+$/.test(client)) filter.clientId = Number(client);

  const [tasks, staff, clients] = await Promise.all([listTasks(filter), listStaff(), clientOptions()]);
  const query = new URLSearchParams({ ...(who !== 'all' && { who }), ...(client !== 'all' && { client }) }).toString();

  return (
    <>
      <PageHead title="Tasks" sub="The team board: client work, internal jobs and the backlog. Finished tasks stay visible for 14 days.">
        <Link href={`/team/tasks/new${client !== 'all' && client !== 'internal' ? `?client=${client}` : ''}`} className="btn">New task</Link>
      </PageHead>

      <form className="filters" method="get">
        <label htmlFor="who" className="small muted">Showing</label>
        <select id="who" name="who" defaultValue={who}>
          <option value="all">Everyone&apos;s tasks</option>
          <option value="mine">My tasks</option>
          <option value="none">Unassigned</option>
          {staff.filter((s) => s.active && s.id !== me.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <label htmlFor="client" className="small muted">for</label>
        <select id="client" name="client" defaultValue={client}>
          <option value="all">All clients and internal</option>
          <option value="internal">Internal only</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn btn--ghost btn--sm">Apply</button>
        {query && <Link href="/team/tasks" className="small">Clear</Link>}
      </form>

      <div className="board">
        {TASK_STATUSES.map((status) => {
          const col = tasks.filter((t) => t.status === status);
          return (
            <section key={status} className="column" aria-label={taskStatusLabel[status]}>
              <div className="column__head">{taskStatusLabel[status]} <span>{col.length}</span></div>
              {col.map((t) => (
                <article key={t.id} className="task-card">
                  <Link href={`/team/tasks/${t.id}`} className="task-card__title">{t.title}</Link>
                  <div className="meta">
                    <span>{t.client_name ?? 'Internal'}</span>
                    {t.request_id && <Link href={`/team/requests/${t.request_id}`}>#{t.request_id}</Link>}
                    {t.due_on && <DueDate due={t.due_on} done={t.status === 'done'} />}
                  </div>
                  <div className="task-card__foot">
                    <div className="row">
                      <Avatar name={t.assignee_name} />
                      <PriorityBadge priority={t.priority} />
                      {!t.assignee_id && (
                        <QuickForm action={takeTask}>
                          <input type="hidden" name="id" value={t.id} />
                          <SubmitButton className="btn btn--link small">Take it</SubmitButton>
                        </QuickForm>
                      )}
                    </div>
                    <QuickForm action={moveTask}>
                      <input type="hidden" name="id" value={t.id} />
                      <AutoSubmitSelect name="status" defaultValue={t.status} className="select-sm" aria-label={`Move "${t.title}"`}>
                        {TASK_STATUSES.map((s) => <option key={s} value={s}>{taskStatusLabel[s]}</option>)}
                      </AutoSubmitSelect>
                    </QuickForm>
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
