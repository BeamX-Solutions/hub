import Link from 'next/link';
import { Empty, PageHead, RequestStatusBadge } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { fmtDate, timeAgo } from '@/lib/format';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { listRequestsForClient } from '@/lib/requests';

export const metadata = { title: 'Requests' };

export default async function PortalRequests({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const me = await clientPage();
  const { view } = await searchParams;
  const closed = view === 'closed';
  const requests = await listRequestsForClient(me.clientId, closed ? ['done', 'declined'] : OPEN_REQUEST_STATUSES);

  return (
    <>
      <PageHead title="Requests" sub="Everything you have asked us to do.">
        <Link href="/portal/requests/new" className="btn">New request</Link>
      </PageHead>
      <nav className="tabs">
        <Link href="/portal/requests" className="tab" aria-current={!closed ? 'page' : undefined}>Open</Link>
        <Link href="/portal/requests?view=closed" className="tab" aria-current={closed ? 'page' : undefined}>Closed</Link>
      </nav>
      <div className="card">
        {requests.length === 0 ? <Empty>{closed ? 'No closed requests yet.' : 'No open requests.'}</Empty> : (
          <ul className="list">
            {requests.map((r) => (
              <li key={r.id} className={`row row--between ${r.status === 'awaiting_client' ? 'row--attention' : ''}`}>
                <div className="grow">
                  <Link href={`/portal/requests/${r.id}`} className="item-title">{r.title}</Link>
                  {r.project_name && <div className="meta"><span>{r.project_name}</span></div>}
                </div>
                <RequestStatusBadge status={r.status} />
                <span className="small faint nowrap" style={{ minWidth: 84, textAlign: 'right' }}>
                  {closed && r.closed_at ? fmtDate(r.closed_at) : timeAgo(r.updated_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
