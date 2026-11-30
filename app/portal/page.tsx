import Link from 'next/link';
import { Timeline } from '@/components/Timeline';
import { Empty, PageHead, RequestStatusBadge } from '@/components/ui';
import { clientActivity } from '@/lib/activity';
import { clientPage } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { listRequestsForClient } from '@/lib/requests';

export const metadata = { title: 'Overview' };

export default async function PortalHome() {
  const me = await clientPage();
  const [open, activity] = await Promise.all([
    listRequestsForClient(me.clientId, OPEN_REQUEST_STATUSES),
    clientActivity(me.clientId, { visibleOnly: true, limit: 12 }),
  ]);
  const waiting = open.filter((r) => r.status === 'awaiting_client');

  return (
    <>
      <PageHead title={`Hi ${me.name.split(' ')[0]}`} sub={`Your BeamX workspace for ${me.clientName}.`}>
        <Link href="/portal/requests/new" className="btn">New request</Link>
      </PageHead>

      {waiting.length > 0 && (
        <div className="notice notice--info" style={{ marginBottom: 16 }}>
          We need your input on {waiting.length === 1 ? 'a request' : `${waiting.length} requests`}:{' '}
          {waiting.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link href={`/portal/requests/${r.id}`}>{r.title}</Link></span>)}
        </div>
      )}

      <div className="grid2">
        <div className="card">
          <div className="card__head"><h2>Open requests</h2><Link href="/portal/requests" className="small">All requests</Link></div>
          {open.length === 0 ? (
            <Empty>Nothing open right now. Need something done? <Link href="/portal/requests/new">Send us a request</Link>.</Empty>
          ) : (
            <ul className="list">
              {open.map((r) => (
                <li key={r.id} className="row row--between">
                  <div className="grow">
                    <Link href={`/portal/requests/${r.id}`} className="item-title">{r.title}</Link>
                    <div className="meta"><span>#{r.id}</span><span>updated {timeAgo(r.updated_at)}</span></div>
                  </div>
                  <RequestStatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="card__head"><h2>Recent work</h2><Link href="/portal/activity" className="small">Full work log</Link></div>
          <Timeline items={activity} linkBase="/portal/requests" />
        </div>
      </div>
    </>
  );
}
