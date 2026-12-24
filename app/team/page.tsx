import Link from 'next/link';
import { ExpiryBadge } from '@/components/ExpiryBadge';
import { Timeline } from '@/components/Timeline';
import { DueDate, Empty, PageHead, PriorityBadge, WaitingBadge } from '@/components/ui';
import { recentActivity } from '@/lib/activity';
import { staffPage } from '@/lib/auth';
import { dayISO, timeAgo, todayISO } from '@/lib/format';
import { fmtAmounts, monthKpis } from '@/lib/kpis';
import { taskStatusLabel } from '@/lib/labels';
import { milestonesDue } from '@/lib/milestones';
import { kindLabel, listRenewals } from '@/lib/renewals';
import { thisMonth } from '@/lib/reports';
import { listRequestsForTeam, listWaitingRequests, requestCounts } from '@/lib/requests';
import { replyWithinHours } from '@/lib/settings';
import { listTasks } from '@/lib/tasks';
import { db } from '@/lib/db';

export const metadata = { title: 'Dashboard' };

export default async function TeamDashboard() {
  const me = await staffPage();
  const [mine, all, newRequests, counts, activity, renewals, down, waiting, limit, dueMilestones, kpis] = await Promise.all([
    listTasks({ assigneeId: me.id, doneDays: 0 }),
    listTasks({ doneDays: 0 }),
    listRequestsForTeam({ statuses: ['new'] }),
    requestCounts(),
    recentActivity(25),
    listRenewals({ withinDays: 30 }),
    db()<{ id: number; name: string }[]>`select id, name from monitors where status = 'down' and paused_at is null order by lower(name)`,
    listWaitingRequests(), replyWithinHours(), milestonesDue(14), monthKpis(thisMonth()),
  ]);
  const lateReplies = waiting.filter((r) => Date.now() - new Date(r.waiting_since!).getTime() >= limit * 3_600_000);
  const today = todayISO();
  const myOpen = mine.filter((t) => t.status !== 'done' && t.status !== 'backlog');
  const overdue = all.filter((t) => t.status !== 'done' && t.due_on && dayISO(t.due_on) < today);
  const unassigned = all.filter((t) => t.status !== 'done' && t.status !== 'backlog' && !t.assignee_id);
  const greeting = (() => {
    const h = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Lagos' }));
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  })();

  return (
    <>
      <PageHead title={`${greeting}, ${me.name.split(' ')[0]}`} sub="Here is what needs attention." />
      {down.length > 0 && (
        <div className="notice notice--error" role="alert" style={{ marginBottom: 16 }}>
          <span>
            {down.length === 1 ? 'A site is down: ' : `${down.length} sites are down: `}
            {down.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link href={`/team/uptime/${m.id}`}>{m.name}</Link></span>)}
          </span>
        </div>
      )}

      {lateReplies.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card__head">
            <h2>Waiting more than {limit} hour{limit === 1 ? '' : 's'} for a reply</h2>
            <Link href="/team/requests?view=waiting" className="small">Everyone waiting</Link>
          </div>
          <ul className="list">
            {lateReplies.slice(0, 6).map((r) => (
              <li key={r.id} className="row row--between">
                <div className="grow">
                  <Link href={`/team/requests/${r.id}`} className="item-title">{r.title}</Link>
                  <div className="meta"><span>{r.client_name}</span></div>
                </div>
                <PriorityBadge priority={r.priority} />
                <WaitingBadge r={r} limitHours={limit} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="stats">
        <Link href="/team/requests?view=new" className="card stat stat--blue">
          <div className="muted">New requests</div><div className="stat__value">{counts.new}</div>
        </Link>
        <Link href="/team/requests?view=waiting" className={`card stat ${lateReplies.length ? 'stat--red' : ''}`}>
          <div className="muted">Waiting on us</div><div className="stat__value">{waiting.length}</div>
        </Link>
        <Link href="/team/tasks?who=mine" className="card stat">
          <div className="muted">My open tasks</div><div className="stat__value">{myOpen.length}</div>
        </Link>
        <Link href="/team/tasks" className={`card stat ${overdue.length ? 'stat--red' : ''}`}>
          <div className="muted">Overdue</div><div className="stat__value">{overdue.length}</div>
        </Link>
        <Link href="/team/tasks?who=none" className="card stat">
          <div className="muted">Unassigned</div><div className="stat__value">{unassigned.length}</div>
        </Link>
      </div>

      <div className="cols2">
        <div className="card">
          <div className="card__head"><h2>My tasks</h2><Link href="/team/tasks?who=mine" className="small">Tasks board</Link></div>
          {myOpen.length === 0 ? <Empty>Nothing assigned to you. {unassigned.length > 0 && <Link href="/team/tasks?who=none">Pick up an unassigned task</Link>}</Empty> : (
            <ul className="list">
              {myOpen.slice(0, 8).map((t) => (
                <li key={t.id} className="row row--between">
                  <div className="grow">
                    <Link href={`/team/tasks/${t.id}`} className="item-title">{t.title}</Link>
                    <div className="meta"><span>{t.client_name ?? 'Internal'}</span><span>{taskStatusLabel[t.status]}</span></div>
                  </div>
                  <PriorityBadge priority={t.priority} showNormal />
                  {t.due_on && <DueDate due={t.due_on} />}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="card__head"><h2>New requests</h2><Link href="/team/requests" className="small">All requests</Link></div>
          {newRequests.length === 0 ? <Empty>No new requests. Nice.</Empty> : (
            <ul className="list">
              {newRequests.slice(0, 8).map((r) => (
                <li key={r.id} className="row row--between">
                  <div className="grow">
                    <Link href={`/team/requests/${r.id}`} className="item-title">{r.title}</Link>
                    <div className="meta"><span>{r.client_name}</span></div>
                  </div>
                  <PriorityBadge priority={r.priority} showNormal />
                  <span className="small faint nowrap">{timeAgo(r.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="stack">
          {/* The KPI page is a monthly look, so it's reached from here rather than the sidebar. */}
          <div className="card">
            <div className="card__head"><h2>This month&apos;s KPIs</h2><Link href="/team/kpis" className="small">All KPIs</Link></div>
            <ul className="list">
              <li className="row row--between"><span className="muted">Collected so far</span><strong>{fmtAmounts(kpis.collected)}</strong></li>
              <li className="row row--between">
                <span className="muted">New clients</span>
                <strong>{kpis.newClients}{kpis.newFromLens > 0 && <span className="small faint"> ({kpis.newFromLens} from Lens)</span>}</strong>
              </li>
              <li className="row row--between">
                <span className="muted">Answered within {kpis.replyTargetHours} h</span>
                <strong>{kpis.targetDue ? `${kpis.withinTarget} of ${kpis.targetDue}` : '—'}</strong>
              </li>
            </ul>
          </div>
          {overdue.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Overdue</h2></div>
              <ul className="list">
                {overdue.map((t) => (
                  <li key={t.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/tasks/${t.id}`} className="item-title">{t.title}</Link>
                      <div className="meta"><span>{t.client_name ?? 'Internal'}</span><span>{taskStatusLabel[t.status]}</span><span>{t.assignee_name ?? 'Unassigned'}</span></div>
                    </div>
                    <PriorityBadge priority={t.priority} showNormal />
                    <DueDate due={t.due_on} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dueMilestones.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Milestones due in the next 2 weeks</h2></div>
              <ul className="list">
                {dueMilestones.slice(0, 8).map((m) => (
                  <li key={m.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/projects/${m.project_id}#milestone-${m.id}`} className="item-title">{m.name}</Link>
                      <div className="meta"><span>{m.client_name ?? 'BeamX'} · {m.project_name}</span><span>{m.tasks_done} of {m.tasks_total} tasks done</span></div>
                    </div>
                    <DueDate due={m.due_on} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {renewals.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Renewals due</h2><Link href="/team/renewals" className="small">All renewals</Link></div>
              <ul className="list">
                {renewals.slice(0, 6).map((r) => (
                  <li key={r.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/renewals/${r.id}`} className="item-title">{r.name}</Link>
                      <div className="meta"><span>{kindLabel[r.kind]}</span><span>{r.client_name ?? 'BeamX'}</span>{r.auto_renew && <span>Auto-renews</span>}</div>
                    </div>
                    <ExpiryBadge r={r} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {overdue.length === 0 && renewals.length === 0 && (
            <div className="card"><Empty>Nothing overdue and no renewals due. All clear.</Empty></div>
          )}
        </div>

        <div className="card">
          <div className="card__head"><h2>Recent activity</h2></div>
          <Timeline items={activity} linkBase="/team/requests" showClient />
        </div>
      </div>
    </>
  );
}
