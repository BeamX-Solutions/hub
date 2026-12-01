import Link from 'next/link';
import { AutoSubmitSelect } from '@/components/forms';
import { Empty, PageHead, PriorityBadge, RequestStatusBadge } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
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
  const [requests, counts, clients] = await Promise.all([listRequestsForTeam({ statuses, clientId }), requestCounts(), clientOptions()]);
  const openCount = OPEN_REQUEST_STATUSES.reduce((n, s) => n + counts[s], 0);
  const tabLabel = (t: View) => (t === 'open' ? 'Open' : t === 'all' ? 'All' : requestStatusLabelTeam[t]);
  // The counts are for all clients, so they are hidden while looking at one client.
  const tabCount = (t: View) => (clientId ? null : t === 'open' ? openCount : t === 'all' ? null : counts[t]);

  return (
    <>
      <PageHead title="Requests" sub={clientId && requests[0] ? <>For {requests[0].client_name} · <Link href="/team/requests">all clients</Link></> : 'Everything clients have asked for, newest activity first.'}>
        <Link href="/team/requests/new" className="btn">Log a request</Link>
      </PageHead>
      <div className="tabs-row">
      <nav className="tabs" aria-label="Filter requests">
        {VIEWS.map((t) => (
          <Link key={t} href={`/team/requests?${new URLSearchParams({ ...(t !== 'open' && { view: t }), ...(clientId && { client: String(clientId) }) })}`} className="tab" aria-current={view === t ? 'page' : undefined}>
            {tabLabel(t)}{!!tabCount(t) && <span className="tab__n">{tabCount(t)}</span>}
          </Link>
        ))}
      </nav>
      <form action="/team/requests" className="tabs-row__filter">
        {view !== 'open' && <input type="hidden" name="view" value={view} />}
        <AutoSubmitSelect name="client" defaultValue={clientId ?? ''} aria-label="Client">
          <option value="">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </AutoSubmitSelect>
        <noscript><button className="btn btn--ghost btn--sm">Show</button></noscript>
      </form>
      </div>
      <div className="card">
        {requests.length === 0 ? (
          <Empty>No requests here.</Empty>
        ) : (
          <ul className="list">
            {requests.map((r) => (
              <li key={r.id}>
                <div className="row row--between">
                  <div className="grow">
                    <Link href={`/team/requests/${r.id}`} className="item-title">{r.title}</Link>
                    <div className="meta" style={{ marginTop: 3 }}>
                      <span>{r.client_name}</span>
                      {r.project_name && <span>{r.project_name}</span>}
                      {r.comment_count > 0 && <span>{r.comment_count} {r.comment_count === 1 ? 'message' : 'messages'}</span>}
                    </div>
                  </div>
                  <div className="row">
                    <RequestStatusBadge status={r.status} team />
                    <PriorityBadge priority={r.priority} showNormal />
                    <span className="small faint nowrap" style={{ minWidth: 84, textAlign: 'right' }}>{timeAgo(r.updated_at)}</span>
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
