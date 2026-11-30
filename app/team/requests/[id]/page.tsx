import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, AutoSubmitSelect, QuickForm, SubmitButton } from '@/components/forms';
import { Thread } from '@/components/Thread';
import { Avatar, DueDate, PageHead, PriorityBadge, RequestStatusBadge, TaskStatusBadge } from '@/components/ui';
import { listProjects } from '@/lib/clients';
import { fmtDateTime } from '@/lib/format';
import { PRIORITIES, REQUEST_STATUSES, priorityLabel, requestStatusLabelTeam } from '@/lib/labels';
import { getRequest, listComments } from '@/lib/requests';
import { tasksForRequest } from '@/lib/tasks';
import { listStaff } from '@/lib/users';
import { setStatus, taskFromRequest, teamComment, updateDetails } from '../actions';

export default async function TeamRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const request = Number.isInteger(id) ? await getRequest(id) : null;
  if (!request) notFound();
  const [comments, tasks, projects, staff] = await Promise.all([
    listComments(id, true), tasksForRequest(id), listProjects(request.client_id, false), listStaff(),
  ]);
  const activeStaff = staff.filter((s) => s.active);

  return (
    <>
      <PageHead
        title={request.title}
        crumbs={<><Link href="/team/requests">Requests</Link> / #{request.id}</>}
        sub={<><Link href={`/team/clients/${request.client_id}`}>{request.client_name}</Link>{request.project_name ? ` / ${request.project_name}` : ''} · opened {fmtDateTime(request.created_at)}</>}
      >
        <PriorityBadge priority={request.priority} />
        <RequestStatusBadge status={request.status} team />
      </PageHead>

      <div className="grid2">
        <div className="stack">
          <Thread request={request} comments={comments} viewer="staff" />
          <div className="card">
            <div className="card__body">
              <ActionForm action={teamComment}>
                <input type="hidden" name="requestId" value={request.id} />
                <div className="field">
                  <label htmlFor="body">Reply</label>
                  <textarea id="body" name="body" rows={5} required placeholder="Write to the client, or tick 'internal note' for the team only." />
                </div>
                <div className="row row--between">
                  <label className="check"><input type="checkbox" name="internal" /> Internal note (team only)</label>
                  <div className="row">
                    <label htmlFor="reply-status" className="small muted">and set status</label>
                    <select id="reply-status" name="status" className="select-sm" defaultValue="">
                      <option value="">unchanged</option>
                      {REQUEST_STATUSES.filter((s) => s !== request.status).map((s) => (
                        <option key={s} value={s}>{requestStatusLabelTeam[s]}</option>
                      ))}
                    </select>
                    <SubmitButton pending="Sending…">Send</SubmitButton>
                  </div>
                </div>
              </ActionForm>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Status</h2></div>
            <div className="card__body">
              <QuickForm action={setStatus}>
                <input type="hidden" name="requestId" value={request.id} />
                <AutoSubmitSelect name="status" defaultValue={request.status} aria-label="Status">
                  {REQUEST_STATUSES.map((s) => <option key={s} value={s}>{requestStatusLabelTeam[s]}</option>)}
                </AutoSubmitSelect>
              </QuickForm>
              <p className="small faint" style={{ marginTop: 8 }}>The client is emailed when the status changes.</p>
            </div>
          </div>

          <div className="card">
            <div className="card__head"><h2>Tasks</h2><span className="small faint">{tasks.filter((t) => t.status === 'done').length}/{tasks.length} done</span></div>
            {tasks.length > 0 && (
              <ul className="list">
                {tasks.map((t) => (
                  <li key={t.id}>
                    <div className="row row--between">
                      <Link href={`/team/tasks/${t.id}`} className="item-title grow">{t.title}</Link>
                      <Avatar name={t.assignee_name} />
                    </div>
                    <div className="meta" style={{ marginTop: 4 }}>
                      <TaskStatusBadge status={t.status} />
                      {t.due_on && <DueDate due={t.due_on} done={t.status === 'done'} />}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="card__body" style={tasks.length ? { borderTop: '1px solid var(--border)' } : undefined}>
              <ActionForm action={taskFromRequest}>
                <input type="hidden" name="requestId" value={request.id} />
                <div className="field">
                  <label htmlFor="task-title">New task</label>
                  <input id="task-title" name="title" required maxLength={160} defaultValue={tasks.length === 0 ? request.title : ''} />
                </div>
                <div className="fields2">
                  <div className="field">
                    <label htmlFor="assigneeId">Assign to</label>
                    <select id="assigneeId" name="assigneeId" defaultValue="">
                      <option value="">Nobody yet</option>
                      {activeStaff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="dueOn">Due</label>
                    <input id="dueOn" name="dueOn" type="date" />
                  </div>
                </div>
                <div><SubmitButton className="btn btn--ghost" pending="Adding…">Add task</SubmitButton></div>
              </ActionForm>
            </div>
          </div>

          <div className="card">
            <div className="card__head"><h2>Details</h2></div>
            <div className="card__body">
              <ActionForm action={updateDetails} reset={false}>
                <input type="hidden" name="requestId" value={request.id} />
                <div className="field">
                  <label htmlFor="d-priority">Priority</label>
                  <select id="d-priority" name="priority" defaultValue={request.priority}>
                    {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="d-project">Project</label>
                  <select id="d-project" name="projectId" defaultValue={request.project_id ?? ''}>
                    <option value="">Not specific to one project</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div><SubmitButton className="btn btn--ghost" pending="Saving…">Save</SubmitButton></div>
              </ActionForm>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
