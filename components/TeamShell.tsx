import { BackLink } from './BackLink';
import { Brand } from './Brand';
import { IconCalendar, IconClients, IconDashboard, IconInvoice, IconProjects, IconRenewals, IconReport, IconRequests, IconSearch, IconSettings, IconTasks, IconTime, IconUptime, IconVault, IconWeekly, IconWiki } from './icons';
import { NavLink } from './NavLink';
import { NavMenu } from './NavMenu';
import { ThemeSwitch } from './ThemeSwitch';
import { Avatar } from './ui';
import { logout } from '@/app/(auth)/actions';
import { db } from '@/lib/db';
import { timeTrackingOn } from '@/lib/settings';
import type { Session } from '@/lib/auth';
import { NavProgress } from './NavProgress';

const Count = ({ n, title }: { n: number; title: string }) => (n > 0 ? <span className="nav-link__count" title={title}>{n}</span> : null);

/** Sidebar layout for the BeamX team side of Hub. */
export async function TeamShell({ me, children }: { me: Session; children: React.ReactNode }) {
  const [counts] = await db()`
    select (select count(*)::int from requests where status = 'new') as new_requests,
           (select count(*)::int from tasks t join task_assignees ta on ta.task_id = t.id where ta.user_id = ${me.id} and t.status not in ('done', 'backlog')) as my_tasks,
           (select count(*)::int from renewals where stopped_at is null
              and expires_on - (now() at time zone 'Africa/Lagos')::date <= 14) as renewals_due,
           exists (select 1 from time_timers where user_id = ${me.id}) as timer_running,
           (select count(*)::int from monitors where status = 'down' and paused_at is null) as sites_down,
           (select count(*)::int from app_errors where resolved_at is null) as open_errors,
           not exists (select 1 from weekly_reports where user_id = ${me.id}
              and week_of = date_trunc('week', now() at time zone 'Africa/Lagos')::date) as weekly_due`;
  const timeOn = await timeTrackingOn();
  return (
    <div className="shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <NavProgress />
      <aside className="sidebar">
        <Brand href="/team" sub="BeamX team" tone="light" />
        <NavMenu>
          <form action="/team/search" role="search" className="nav-search">
            <IconSearch />
            <input name="q" type="search" placeholder="Search" aria-label="Search everything" />
          </form>
          <NavLink href="/team" exact><span className="nav-link__label"><IconDashboard />Dashboard</span></NavLink>
          <NavLink href="/team/requests"><span className="nav-link__label"><IconRequests />Requests</span><Count n={counts.new_requests} title="New requests" /></NavLink>
          <NavLink href="/team/tasks"><span className="nav-link__label"><IconTasks />Tasks</span><Count n={counts.my_tasks} title="Assigned to you" /></NavLink>
          <NavLink href="/team/projects"><span className="nav-link__label"><IconProjects />Projects</span></NavLink>
          <NavLink href="/team/calendar"><span className="nav-link__label"><IconCalendar />Calendar</span></NavLink>
          {timeOn && <NavLink href="/team/time"><span className="nav-link__label"><IconTime />Time</span>{counts.timer_running && <span className="nav-link__live" title="Your timer is running" />}</NavLink>}

          <div className="nav-section">Clients</div>
          <NavLink href="/team/clients"><span className="nav-link__label"><IconClients />Clients</span></NavLink>
          <NavLink href="/team/reports"><span className="nav-link__label"><IconReport />Reports</span></NavLink>
          <NavLink href="/team/invoices"><span className="nav-link__label"><IconInvoice />Invoices</span></NavLink>
          <NavLink href="/team/renewals"><span className="nav-link__label"><IconRenewals />Renewals</span><Count n={counts.renewals_due} title="Expired or due within 14 days" /></NavLink>
          <NavLink href="/team/uptime"><span className="nav-link__label"><IconUptime />Uptime</span>{counts.sites_down > 0 && <span className="nav-link__count nav-link__count--bad" title="Sites down">{counts.sites_down}</span>}</NavLink>

          <div className="nav-section">Team</div>
          <NavLink href="/team/weekly"><span className="nav-link__label"><IconWeekly />Weekly reports</span>{counts.weekly_due && <span className="nav-link__live nav-link__live--due" title="You have not written this week's report" />}</NavLink>
          <NavLink href="/team/vault"><span className="nav-link__label"><IconVault />Vault</span></NavLink>
          <NavLink href="/team/wiki"><span className="nav-link__label"><IconWiki />Wiki</span></NavLink>
          {me.isAdmin && (
            <NavLink href="/team/settings" also={['/team/people', '/team/errors']}>
              <span className="nav-link__label"><IconSettings />Admin</span>
              {counts.open_errors > 0 && <span className="nav-link__count nav-link__count--bad" title="Open errors">{counts.open_errors}</span>}
            </NavLink>
          )}
        </NavMenu>
        <div className="sidebar__foot">
          <NavLink href="/account" className="me" exact>
            <Avatar name={me.name} size="md" />
            <span className="me__text">
              <span className="me__name">{me.name}</span>
              <span className="small faint">{me.isAdmin ? 'Admin' : 'Staff'} · Account</span>
            </span>
          </NavLink>
          <div className="sidebar__actions">
            <form action={logout}>
              <button className="btn btn--nav sidebar__signout">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="icon" aria-hidden focusable="false">
                  <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />
                </svg>
                Sign out
              </button>
            </form>
            <ThemeSwitch />
          </div>
        </div>
      </aside>
      <main className="main" id="main" tabIndex={-1}><BackLink />{children}</main>
    </div>
  );
}
