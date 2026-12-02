import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Thread } from '@/components/Thread';
import { PageHead, RequestStatusBadge } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { requestHistory, type Activity } from '@/lib/activity';
import { fmtDayYear } from '@/lib/format';
import { listAttachments } from '@/lib/attachments';
import { getRequestForClient, listComments } from '@/lib/requests';
import { FileField } from '@/components/FileField';
import { tasksForRequest } from '@/lib/tasks';
import { clientComment } from '../../actions';
import { emailRepliesOn } from '@/lib/replies';

/** "Request sent", "In progress", "You replied"… from a history entry's summary. */
function progressLabel(a: Activity): string {
  if (a.kind === 'request_created') return 'Request sent';
  const after = a.summary.split(': ').pop() ?? '';
  if (after.startsWith('marked ')) { const st = after.slice(7); return st.charAt(0).toUpperCase() + st.slice(1); }
  if (after === 'client replied') return 'You replied';
  if (after === 'reopened by client') return 'Reopened';
  return after.charAt(0).toUpperCase() + after.slice(1);
}

export default async function PortalRequestPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }>;
}) {
  const me = await clientPage();
  const id = Number((await params).id);
  // Scoped to the signed-in client: another client's request is simply "not found".
  const request = Number.isInteger(id) ? await getRequestForClient(id, me.clientId) : null;
  if (!request) notFound();
  const [comments, tasks, history, { new: isNew }, attachments] = await Promise.all([
    listComments(id, false), tasksForRequest(id), requestHistory(id, me.clientId), searchParams, listAttachments(id, false),
  ]);
  // Clients see progress on the work, but not internal-only tasks or who is doing what.
  const visibleTasks = tasks.filter((t) => t.show_to_client);
  const closed = request.status === 'done' || request.status === 'declined';

  return (
    <>
      <PageHead
        title={request.title}
        crumbs={<Link href="/portal/requests">Requests</Link>}
        sub={`${request.project_name ? `${request.project_name} · ` : ''}Opened ${fmtDayYear(request.created_at)}`}
      >
        <RequestStatusBadge status={request.status} />
      </PageHead>
      {isNew && <p className="notice" style={{ marginBottom: 16 }}>Thanks! Your request has been sent to the BeamX team. We will reply here and by email.</p>}
      <div className="grid2">
        <div className="card">
          <div className="card__body">
            <Thread request={request} comments={comments} viewer="client" attachments={attachments} />
            <div className="reply-box">
              <ActionForm action={clientComment}>
                <input type="hidden" name="requestId" value={request.id} />
                <textarea id="body" name="body" rows={4} required aria-label="Reply" placeholder={closed ? 'Reply to BeamX (this reopens the request).' : 'Reply to BeamX.'} />
                <FileField compact />
                <div className="row row--between">
                  <span className="small faint">{emailRepliesOn() ? 'You can also reply to our emails about this request.' : ''}</span>
                  <SubmitButton pending="Sending…">Reply</SubmitButton>
                </div>
              </ActionForm>
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card__head"><h2>Progress</h2></div>
          <ul className="timeline">
            {history.map((h, i) => (
              <li key={h.id}>
                <span className={`dot ${i === 0 && !closed ? '' : 'dot--done'}`} />
                <div className="timeline__body">
                  <div className="timeline__title">{progressLabel(h)}</div>
                  <div className="meta"><span>{fmtDayYear(h.created_at)}</span></div>
                </div>
              </li>
            ))}
          </ul>
          {visibleTasks.length > 0 && (
            <>
              <div className="timeline-day">Work items</div>
              <ul className="checklist">
                {visibleTasks.map((t) => (
                  <li key={t.id} className={t.status === 'done' ? 'is-done' : ''}>
                    <span className="checklist__dot" aria-hidden /><span className="grow">{t.title}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </>
  );
}
