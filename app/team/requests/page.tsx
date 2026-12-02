import Link from 'next/link';
import { AutoSubmitSelect } from '@/components/forms';
import { Empty, PageHead, PriorityBadge, RequestStatusBadge, WaitingBadge } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { fmtHours, timeAgo } from '@/lib/format';
import { OPEN_REQUEST_STATUSES, REQUEST_STATUSES, requestStatusLabelTeam, type RequestStatus } from '@/lib/labels';
import { firstReplyStats, listRequestsForTeam, listWaitingRequests, requestCounts } from '@/lib/requests';
import { replyWithinHours } from '@/lib/settings';

export const metadata = { title: 'Requests' };

const VIEWS = ['open', 'waiting', ...REQUEST_STATUSES, 'all'] as const;
type View = (typeof VIEWS)[number];

export default async function TeamRequests({ searchParams }: { searchParams: Promise<{ view?: string; client?: string }> }) {
  const { view: raw, client } = await searchParams;
  const clientId = /^\d+$/.test(client ?? '') ? Number(client) : undefined;
  const view: View = (VIEWS as readonly string[]).includes(raw ?? '') ? (raw as View) : 'open';
  const statuses: RequestStatus[] | undefined = view === 'open' ? OPEN_REQUEST_STATUSES : view === 'all' || view === 'waiting' ? undefined : [view];
  const [listed, counts, clients, waiting, limit, stats] = await Promise.all([
    view === 'waiting' ? Promise.resolve(null) : listRequestsForTeam({ statuses, clientId }), requestCounts(), clientOptions(),
    listWaitingRequests(), replyWithinHours(), firstReplyStats(30),
  ]);
  const requests = listed ?? waiting.filter((r) => !clientId || r.client_id === clientId);
  const openCount = OPEN_REQUEST_STATUSES.reduce((n, s) => n + counts[s], 0);
  const tabLabel = (t: View) => (t === 'open' ? 'Open' : t === 'all' ? 'All' : t === 'waiting' ? 'Waiting on us' : requestStatusLabelTeam[t]);
  // The counts are for all clients, so they are hidden while looking at one client.
  const tabCount = (t: View) => (clientId ? null : t === 'open' ? openCount : t === 'all' ? null : t === 'waiting' ? waiting.length : counts[t]);
  const late = waiting.filter((r) => Date.now() - new Date(r.waiting_since!).getTime() >= limit * 3_600_000).length;

  return (
    <>
      <PageHead title="Requests" sub={clientId && requests[0] ? <>For {requests[0].client_name} · <Link href="/team/requests">all clients</Link></> : (
        <>
          Everything clients have asked for, newest activity first.
          {stats.answered > 0 && <> Last 30 days: first reply in {fmtHours(stats.avgHours ?? 0)} on average, over {stats.answered} request{stats.answered === 1 ? '' : 's'}.</>}
        </>
      )}>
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
      {view === 'waiting' && <p className="small muted" style={{ margin: '0 0 12px' }}>
        Requests where the client&apos;s latest message has no reply from BeamX yet, longest wait first. Hub flags them after {limit} hours (Admin → Settings). Internal notes and status changes don&apos;t count as a reply.
      </p>}
      {view !== 'waiting' && late > 0 && !clientId && (
        <p className="notice notice--error" role="alert" style={{ marginBottom: 12 }}>
          <span>{late === 1 ? 'A request has' : `${late} requests have`} waited more than {limit} hour{limit === 1 ? '' : 's'} for a reply. <Link href="/team/requests?view=waiting">See who is waiting</Link></span>
        </p>
      )}
      <div className="card">
        {requests.length === 0 ? (
          <Empty>{view === 'waiting' ? 'Nobody is waiting for a reply.' : 'No requests here.'}</Empty>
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
                    <WaitingBadge r={r} limitHours={limit} />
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
