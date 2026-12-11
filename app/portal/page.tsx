import Link from 'next/link';
import { Timeline } from '@/components/Timeline';
import { Empty, PageHead, RequestStatusBadge } from '@/components/ui';
import { clientActivity } from '@/lib/activity';
import { clientPage } from '@/lib/auth';
import { timeAgo } from '@/lib/format';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { kindLabel, listRenewals } from '@/lib/renewals';
import { listRequestsForClient } from '@/lib/requests';
import { ExpiryBadge } from '@/components/ExpiryBadge';
import { UptimeBadge } from '@/components/UptimeBadge';
import { fmtPct, listMonitors } from '@/lib/uptime';
import { dayStr, perLabel, plansForClient } from '@/lib/plans';
import { fmtDayYear, fmtMoney } from '@/lib/format';
import { clientPlans } from '@/lib/milestones';

export const metadata = { title: 'Overview' };

export default async function PortalHome() {
  const me = await clientPage();
  const [open, activity, renewals, sites, plans, projectPlans] = await Promise.all([
    listRequestsForClient(me.clientId, OPEN_REQUEST_STATUSES),
    clientActivity(me.clientId, { visibleOnly: true, limit: 12 }),
    listRenewals({ clientId: me.clientId, clientView: true }),
    listMonitors({ clientId: me.clientId, clientView: true }),
    plansForClient(me.clientId),
    clientPlans(me.clientId),
  ]);
  const waiting = open.filter((r) => r.status === 'awaiting_client');

  return (
    <>
      <PageHead title={`Your BeamX workspace for ${me.clientName}.`}>
        <Link href="/portal/requests/new" className="btn">New request</Link>
      </PageHead>

      {waiting.length > 0 && (
        <div className="notice notice--info" style={{ marginBottom: 16 }}>
          <span className="notice__text">
            We need your input on {waiting.length === 1 ? 'a request' : `${waiting.length} requests`}:{' '}
            {waiting.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link href={`/portal/requests/${r.id}`}>{r.title}</Link></span>)}
          </span>
        </div>
      )}

      {/* Requests and recent work on the left (the long, changing parts); plan, sites and renewals on the right. */}
      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Open requests</h2><Link href="/portal/requests" className="small">All requests</Link></div>
            {open.length === 0 ? (
              <Empty>Nothing open right now. Need something done? <Link href="/portal/requests/new">Send us a request</Link>.</Empty>
            ) : (
              <ul className="list">
                {open.map((r) => (
                  <li key={r.id} className={`row row--between ${r.status === 'awaiting_client' ? 'row--attention' : ''}`}>
                    <div className="grow">
                      <Link href={`/portal/requests/${r.id}`} className="item-title">{r.title}</Link>
                    </div>
                    <RequestStatusBadge status={r.status} />
                    <span className="small faint nowrap" style={{ minWidth: 84, textAlign: 'right' }}>{timeAgo(r.updated_at)}</span>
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
        <div className="stack">
          {projectPlans.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Your projects</h2><Link href="/portal/projects" className="small">See the plans</Link></div>
              <ul className="list">
                {projectPlans.map((p) => {
                  const done = p.milestones.filter((m) => m.completed_at).length;
                  const now = p.milestones.find((m) => !m.completed_at);
                  return (
                    <li key={p.project_id}>
                      <div className="row row--between">
                        <Link href="/portal/projects" className="item-title">{p.project_name}</Link>
                        <span className="small muted nowrap">{done} of {p.milestones.length} done</span>
                      </div>
                      <span className="meter meter--wide" aria-hidden="true"><span style={{ width: `${Math.round((done / p.milestones.length) * 100)}%` }} /></span>
                      <div className="meta">{now ? <>Next: {now.name}{now.due_on && <>, target {fmtDayYear(now.due_on)}</>}</> : 'All done'}</div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {plans.map((p) => (
            <div className="card" key={p.id}>
              <div className="card__head"><h2>Your plan: {p.name}</h2></div>
              <div className="card__body stack">
                {p.includes && <p className="pre" style={{ margin: 0 }}>{p.includes}</p>}
                <p className="small muted" style={{ margin: 0 }}>{fmtMoney(p.total)} {perLabel[p.frequency]} · next invoice {fmtDayYear(dayStr(p.next_issue))}</p>
              </div>
            </div>
          ))}
          {sites.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Your sites</h2><Link href="/portal/status" className="small">Status page</Link></div>
              <p className="small muted" style={{ margin: 0, padding: '12px 16px 0' }}>We check these every 5 minutes and are alerted straight away if one goes down.</p>
              <ul className="list site-list">
                {sites.map((m) => (
                  <li key={m.id}>
                    <div className="grow">
                      <div className="item-title">{m.name}</div>
                      <div className="meta"><span>{m.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span></div>
                      {m.uptime != null && <div className="meta">{fmtPct(m.uptime)} online in the last 30 days</div>}
                    </div>
                    <UptimeBadge m={m} client />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {renewals.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Domains &amp; renewals</h2></div>
              <p className="small muted" style={{ margin: 0, padding: '12px 16px 0' }}>We keep track of these so nothing expires by surprise.</p>
              <ul className="list">
                {renewals.map((r) => (
                  <li key={r.id} className="row row--between">
                    <div className="grow">
                      <div className="item-title">{r.name}</div>
                      <div className="meta"><span>{kindLabel[r.kind]}</span></div>
                      {r.auto_renew && <div className="meta">Renews automatically</div>}
                    </div>
                    <ExpiryBadge r={r} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
