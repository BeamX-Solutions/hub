import { Brand } from './Brand';
import { NavLink } from './NavLink';
import { ThemeSwitch } from './ThemeSwitch';
import { logout } from '@/app/(auth)/actions';
import type { Session } from '@/lib/auth';

/** Top-bar layout for the client side of Hub. */
export function PortalShell({ me, children }: { me: Session; children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div className="topbar__inner">
          <Brand href="/portal" sub={me.clientName ?? undefined} />
          <nav className="topbar__nav" aria-label="Main">
            <NavLink href="/portal" exact className="topnav-link">Overview</NavLink>
            <NavLink href="/portal/requests" className="topnav-link">Requests</NavLink>
            <NavLink href="/portal/activity" className="topnav-link">Work log</NavLink>
            <NavLink href="/portal/reports" className="topnav-link">Reports</NavLink>
            <NavLink href="/portal/invoices" className="topnav-link">Invoices</NavLink>
            {me.role === 'client_admin' && <NavLink href="/portal/team" className="topnav-link">Your team</NavLink>}
          </nav>
          <div className="topbar__right">
            <NavLink href="/account" className="topbar__link">{me.name}</NavLink>
            <form action={logout}><button className="topbar__link topbar__btn">Sign out</button></form>
            <ThemeSwitch />
          </div>
        </div>
      </header>
      <main className="portal-main">{children}</main>
    </>
  );
}
