import Link from 'next/link';
import { Empty, PageHead, PriorityBadge, RequestStatusBadge } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { OPEN_REQUEST_STATUSES, REQUEST_STATUSES, requestStatusLabelTeam, type RequestStatus } from '@/lib/labels';
import { listRequestsForTeam, requestCounts } from '@/lib/requests';

export const metadata = { title: 'Requests' };

const VIEWS = ['open', ...REQUEST_STATUSES, 'all'] as const;
type View = (typeof VIEWS)[number];

export default async function TeamRequests({ searchParams }: { searchParams: Promise<{ view?: string; client?: string }> }) {
  const { view: raw, client } = await searchParams;
  const clientId = /^\d+$/.test(client ?? '') ? Number(client) : undefined;
  const view: View = (VIEWS as readonly string[]).includes(raw ?? '') ? (raw as View) : 'open';
  const statuses: RequestStatus[] | undefined = view === 'open' ? OPEN_REQUEST_STATUSES : view === 'all' ? undefined : [view];
  const [requests, counts] = await Promise.all([listRequestsForTeam({ statuses, clientId }), requestCounts()]);
  const openCount = OPEN_REQUEST_STATUSES.reduce((n, s) => n + counts[s], 0);
  const tabLabel = (t: View) => (t === 'open' ? 'Open' : t === 'all' ? 'All' : requestStatusLabelTeam[t]);
  // The counts are for all clients, so they are hidden while looking at one client.
  const tabCount = (t: View) => (clientId ? null : t === 'open' ? openCount : t === 'all' ? null : counts[t]);

  return (
    <>
      <PageHead title="Requests" sub={clientId && requests[0] ? <>For {requests[0].client_name} · <Link href="/team/requests">all clients</Link></> : 'Everything clients have asked for, newest activity first.'}>
        <Link href="/team/requests/new" className="btn">Log a request</Link>
      </PageHead>
      <nav className="tabs" aria-label="Filter requests">
        {VIEWS.map((t) => (
          <Link key={t} href={`/team/requests?${new URLSearchParams({ ...(t !== 'open' && { view: t }), ...(clientId && { client: String(clientId) }) })}`} className="tab" aria-current={view === t ? 'page' : undefined}>
            {tabLabel(t)}{tabCount(t) != null && <span className="tab__n">{tabCount(t)}</span>}
          </Link>
        ))}
      </nav>
      <div className="card">
        {requests.length === 0 ? (
          <Empty>No requests here.</Empty>
        ) : (
          <ul className="list">
            {requests.map((r) => (
              <li key={r.id}>
                <div className="row row--between row--top">
                  <div className="grow">
                    <Link href={`/team/requests/${r.id}`} className="item-title">{r.title}</Link>
                    <div className="meta" style={{ marginTop: 3 }}>
                      <span>#{r.id}</span>
                      <span>{r.client_name}{r.project_name ? ` / ${r.project_name}` : ''}</span>
                      <span>{r.comment_count} {r.comment_count === 1 ? 'message' : 'messages'}</span>
                      <span>updated {timeAgo(r.updated_at)}</span>
                    </div>
                  </div>
                  <div className="row">
                    <PriorityBadge priority={r.priority} />
                    <RequestStatusBadge status={r.status} team />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
