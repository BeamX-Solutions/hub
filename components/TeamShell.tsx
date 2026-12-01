import { Brand } from './Brand';
import { NavLink } from './NavLink';
import { ThemeSwitch } from './ThemeSwitch';
import { logout } from '@/app/(auth)/actions';
import { db } from '@/lib/db';
import type { Session } from '@/lib/auth';

/** Sidebar layout for the BeamX team side of Hub. */
export async function TeamShell({ me, children }: { me: Session; children: React.ReactNode }) {
  const [counts] = await db()`
    select (select count(*)::int from requests where status = 'new') as new_requests,
           (select count(*)::int from tasks where assignee_id = ${me.id} and status not in ('done', 'backlog')) as my_tasks,
           (select count(*)::int from renewals where stopped_at is null
              and expires_on - (now() at time zone 'Africa/Lagos')::date <= 14) as renewals_due`;
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand href="/team" sub="BeamX team" />
        <NavLink href="/team" exact>Dashboard</NavLink>
        <NavLink href="/team/requests">
          Requests {counts.new_requests > 0 && <span className="nav-link__count" title="New requests">{counts.new_requests}</span>}
        </NavLink>
        <NavLink href="/team/tasks">
          Tasks {counts.my_tasks > 0 && <span className="nav-link__count" title="Assigned to you">{counts.my_tasks}</span>}
        </NavLink>
        <NavLink href="/team/clients">Clients</NavLink>
        <NavLink href="/team/renewals">
          Renewals {counts.renewals_due > 0 && <span className="nav-link__count" title="Expired or due within 14 days">{counts.renewals_due}</span>}
        </NavLink>
        <NavLink href="/team/vault">Vault</NavLink>
        {me.isAdmin && (
          <>
            <div className="nav-section">Admin</div>
            <NavLink href="/team/people">Team members</NavLink>
          </>
        )}
        <div className="sidebar__foot">
          <div className="me">
            <div className="me__name">{me.name}</div>
            <div className="small faint">{me.isAdmin ? 'Admin' : 'Staff'}</div>
          </div>
          <div className="sidebar__actions">
            <NavLink href="/account">Account</NavLink>
            <form action={logout}><button className="btn btn--nav">Sign out</button></form>
            <ThemeSwitch />
          </div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
