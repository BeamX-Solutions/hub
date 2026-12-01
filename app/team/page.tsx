import Link from 'next/link';
import { Timeline } from '@/components/Timeline';
import { DueDate, Empty, PageHead, PriorityBadge, RequestStatusBadge, TaskStatusBadge } from '@/components/ui';
import { recentActivity } from '@/lib/activity';
import { staffPage } from '@/lib/auth';
import { dayISO, timeAgo, todayISO } from '@/lib/format';
import { listRequestsForTeam, requestCounts } from '@/lib/requests';
import { kindLabel, listRenewals } from '@/lib/renewals';
import { listTasks } from '@/lib/tasks';
import { ExpiryBadge } from './renewals/parts';

export const metadata = { title: 'Dashboard' };

export default async function TeamDashboard() {
  const me = await staffPage();
  const [mine, all, newRequests, counts, activity, renewals] = await Promise.all([
    listTasks({ assigneeId: me.id, doneDays: 0 }),
    listTasks({ doneDays: 0 }),
    listRequestsForTeam({ statuses: ['new'] }),
    requestCounts(),
    recentActivity(25),
    listRenewals({ withinDays: 30 }),
  ]);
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

      <div className="stats">
        <Link href="/team/requests?view=new" className="card stat">
          <div className="small muted">New requests</div><div className="stat__value">{counts.new}</div>
        </Link>
        <Link href="/team/tasks?who=mine" className="card stat">
          <div className="small muted">My open tasks</div><div className="stat__value">{myOpen.length}</div>
        </Link>
        <Link href="/team/tasks" className="card stat">
          <div className="small muted">Overdue tasks</div>
          <div className="stat__value" style={overdue.length ? { color: 'var(--danger)' } : undefined}>{overdue.length}</div>
        </Link>
        <Link href="/team/requests?view=awaiting_client" className="card stat">
          <div className="small muted">Awaiting client</div><div className="stat__value">{counts.awaiting_client}</div>
        </Link>
      </div>

      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>My tasks</h2><Link href="/team/tasks?who=mine" className="small">Board</Link></div>
            {myOpen.length === 0 ? <Empty>Nothing assigned to you. {unassigned.length > 0 && <Link href="/team/tasks?who=none">Pick up an unassigned task</Link>}</Empty> : (
              <ul className="list">
                {myOpen.slice(0, 12).map((t) => (
                  <li key={t.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/tasks/${t.id}`} className="item-title">{t.title}</Link>
                      <div className="meta"><span>{t.client_name ?? 'Internal'}</span>{t.due_on && <DueDate due={t.due_on} />}</div>
                    </div>
                    <PriorityBadge priority={t.priority} />
                    <TaskStatusBadge status={t.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card__head"><h2>New requests</h2><Link href="/team/requests" className="small">All requests</Link></div>
            {newRequests.length === 0 ? <Empty>No new requests. Nice.</Empty> : (
              <ul className="list">
                {newRequests.slice(0, 10).map((r) => (
                  <li key={r.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/requests/${r.id}`} className="item-title">{r.title}</Link>
                      <div className="meta"><span>{r.client_name}</span><span>{timeAgo(r.created_at)}</span></div>
                    </div>
                    <PriorityBadge priority={r.priority} />
                    <RequestStatusBadge status={r.status} team />
                  </li>
                ))}
              </ul>
            )}
          </div>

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

          {overdue.length > 0 && (
            <div className="card">
              <div className="card__head"><h2>Overdue</h2></div>
              <ul className="list">
                {overdue.map((t) => (
                  <li key={t.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/tasks/${t.id}`} className="item-title">{t.title}</Link>
                      <div className="meta"><span>{t.assignee_name ?? 'Unassigned'}</span><span>{t.client_name ?? 'Internal'}</span><DueDate due={t.due_on} /></div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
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
