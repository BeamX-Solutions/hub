import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, QuickForm, SubmitButton } from '@/components/forms';
import { Thread } from '@/components/Thread';
import { Avatar, DueDate, PageHead, PriorityBadge, RequestStatusBadge } from '@/components/ui';
import { listProjects } from '@/lib/clients';
import { fmtDayYear, fmtHours } from '@/lib/format';
import { replyWithinHours } from '@/lib/settings';
import { PRIORITIES, REQUEST_STATUSES, priorityLabel, requestStatusLabelTeam } from '@/lib/labels';
import { listAttachments } from '@/lib/attachments';
import { getRequest, listComments } from '@/lib/requests';
import { FileField } from '@/components/FileField';
import { tasksForRequest } from '@/lib/tasks';
import { listStaff } from '@/lib/users';
import { setStatus, taskFromRequest, teamComment, updateDetails } from '../actions';
import { viewAsClient } from '../../clients/actions';
import { clientRecipients } from '@/lib/notify';

export default async function TeamRequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ emailed?: string }> }) {
  const id = Number((await params).id);
  const emailed = (await searchParams).emailed;
  const request = Number.isInteger(id) ? await getRequest(id) : null;
  if (!request) notFound();
  const [comments, tasks, projects, staff, attachments, limit, recipients] = await Promise.all([
    listComments(id, true), tasksForRequest(id), listProjects(request.client_id, false), listStaff(), listAttachments(id, true), replyWithinHours(),
    clientRecipients(request.client_id),
  ]);
  const waitedHours = request.waiting_since ? (Date.now() - new Date(request.waiting_since).getTime()) / 3_600_000 : 0;
  const activeStaff = staff.filter((s) => s.active);

  return (
    <>
      <PageHead
        title={request.title}
        crumbs={<Link href="/team/requests">Requests</Link>}
        sub={<><Link href={`/team/clients/${request.client_id}`}>{request.client_name}</Link>{request.project_name ? ` · ${request.project_name}` : ''} · Opened {fmtDayYear(request.created_at)}</>}
      >
        <PriorityBadge priority={request.priority} showNormal />
        <RequestStatusBadge status={request.status} team />
        <form action={viewAsClient}>
          <input type="hidden" name="clientId" value={request.client_id} />
          <input type="hidden" name="requestId" value={request.id} />
          <button className="btn btn--ghost btn--sm" title="See this request the way the client sees it">Client&apos;s view</button>
        </form>
      </PageHead>

      {emailed !== undefined && Number(emailed) > 0 && (
        <p className="notice" role="status" style={{ marginBottom: 16 }}>
          <span>Request logged. We emailed {Number(emailed) === 1 ? 'the 1 person' : `all ${Number(emailed)} people`} at {request.client_name} who use the portal.</span>
        </p>
      )}
      {recipients.length === 0 && (
        <p className="notice notice--warn" role="status" style={{ marginBottom: 16 }}>
          <span>
            Nobody at {request.client_name} gets emails from Hub yet: they have no one in the portal who has set up an account.
            {' '}<Link href={`/team/clients/${request.client_id}`}>Invite someone from the client&apos;s page</Link>, or let them know another way.
          </span>
        </p>
      )}
      {request.waiting_since && (
        <p className={`notice ${waitedHours >= limit ? 'notice--error' : 'notice--warn'}`} role="status" style={{ marginBottom: 16 }}>
          <span>
            {request.team_replied ? "The client's latest message" : 'This request'} has waited {fmtHours(waitedHours)} for a reply from BeamX.
            {' '}An internal note or a status change doesn&apos;t count: write to the client below.
          </span>
        </p>
      )}
      <div className="grid2">
        <div className="card">
          <div className="card__body">
            <Thread request={request} comments={comments} viewer="staff" attachments={attachments} />
            <div className="reply-box">
              <ActionForm action={teamComment}>
                <input type="hidden" name="requestId" value={request.id} />
                <textarea id="body" name="body" rows={4} required aria-label="Reply" placeholder="Write to the client, or tick 'internal note' for the team only." />
                <FileField compact />
                <div className="row row--between">
                  <div className="row">
                    <label className="check"><input type="checkbox" name="internal" /> Internal note</label>
                    <label htmlFor="reply-status" className="small muted">and set status</label>
                    <select id="reply-status" name="status" className="select-sm" defaultValue="">
                      <option value="">—</option>
                      {REQUEST_STATUSES.filter((st) => st !== request.status).map((st) => (
                        <option key={st} value={st}>{requestStatusLabelTeam[st]}</option>
                      ))}
                    </select>
                  </div>
                  <SubmitButton pending="Sending…">Send</SubmitButton>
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
                <div className="pill-group" role="group" aria-label="Set status">
                  {REQUEST_STATUSES.map((st) => (
                    <button key={st} name="status" value={st} className="pill-btn" aria-pressed={st === request.status} disabled={st === request.status}>
                      {requestStatusLabelTeam[st]}
                    </button>
                  ))}
                </div>
              </QuickForm>
              <p className="small faint" style={{ marginTop: 10 }}>The client is emailed when the status changes.</p>
            </div>
          </div>

          <div className="card">
            <div className="card__head"><h2>Tasks</h2><span className="small faint">{tasks.filter((t) => t.status === 'done').length}/{tasks.length} done</span></div>
            {tasks.length > 0 && (
              <ul className="checklist">
                {tasks.map((t) => (
                  <li key={t.id} className={t.status === 'done' ? 'is-done' : ''}>
                    <span className="checklist__dot" aria-hidden />
                    <Link href={`/team/tasks/${t.id}`} className="grow">{t.title}</Link>
                    {t.status !== 'done' && t.due_on && <DueDate due={t.due_on} />}
                    {t.assignee_names.length ? <span className="avatars">{t.assignee_names.map((n) => <Avatar key={n} name={n} />)}</span> : <Avatar name={null} />}
                  </li>
                ))}
              </ul>
            )}
            <div className="card__body" style={tasks.length ? { borderTop: '1px solid var(--border)' } : undefined}>
              <ActionForm action={taskFromRequest}>
                <input type="hidden" name="requestId" value={request.id} />
                <input id="task-title" name="title" required maxLength={160} aria-label="New task" placeholder="New task" defaultValue={tasks.length === 0 ? request.title : ''} />
                <div className="fields2">
                  <select id="assigneeId" name="assigneeId" defaultValue="" aria-label="Assign to">
                    <option value="">Assign to…</option>
                    {activeStaff.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <input id="dueOn" name="dueOn" type="date" aria-label="Due" />
                </div>
                <SubmitButton className="btn btn--ghost" pending="Adding…">Add task</SubmitButton>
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
