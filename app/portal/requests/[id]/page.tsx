import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Thread } from '@/components/Thread';
import { PageHead, PriorityBadge, RequestStatusBadge } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { getRequestForClient, listComments } from '@/lib/requests';
import { tasksForRequest } from '@/lib/tasks';
import { clientComment } from '../../actions';

export default async function PortalRequestPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }>;
}) {
  const me = await clientPage();
  const id = Number((await params).id);
  // Scoped to the signed-in client: another client's request is simply "not found".
  const request = Number.isInteger(id) ? await getRequestForClient(id, me.clientId) : null;
  if (!request) notFound();
  const [comments, tasks, { new: isNew }] = await Promise.all([listComments(id, false), tasksForRequest(id), searchParams]);
  // Clients see progress on the work, but not internal-only tasks or who is doing what.
  const visibleTasks = tasks.filter((t) => t.show_to_client);
  const closed = request.status === 'done' || request.status === 'declined';

  return (
    <>
      <PageHead
        title={request.title}
        crumbs={<><Link href="/portal/requests">Requests</Link> / #{request.id}</>}
        sub={`${request.project_name ? `${request.project_name} · ` : ''}opened ${fmtDateTime(request.created_at)}`}
      >
        <PriorityBadge priority={request.priority} />
        <RequestStatusBadge status={request.status} />
      </PageHead>
      {isNew && <p className="notice" style={{ marginBottom: 16 }}>Thanks! Your request has been sent to the BeamX team. We will reply here and by email.</p>}
      <div className="grid2">
        <div className="stack">
          <Thread request={request} comments={comments} viewer="client" />
          <div className="card">
            <div className="card__body">
              <ActionForm action={clientComment}>
                <input type="hidden" name="requestId" value={request.id} />
                <div className="field">
                  <label htmlFor="body">{closed ? 'Reply (this will reopen the request)' : 'Reply'}</label>
                  <textarea id="body" name="body" rows={4} required />
                </div>
                <div><SubmitButton pending="Sending…">Send</SubmitButton></div>
              </ActionForm>
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card__head"><h2>Progress</h2></div>
          {visibleTasks.length === 0 ? (
            <div className="empty">{request.status === 'new' ? 'We will review this shortly.' : 'No work items yet.'}</div>
          ) : (
            <ul className="list">
              {visibleTasks.map((t) => (
                <li key={t.id} className="row row--between">
                  <span className="grow">{t.title}</span>
                  <span className={`badge ${t.status === 'done' ? 'badge--green' : t.status === 'backlog' || t.status === 'todo' ? '' : 'badge--amber'}`}>
                    {t.status === 'done' ? 'Done' : t.status === 'backlog' || t.status === 'todo' ? 'Planned' : 'In progress'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
