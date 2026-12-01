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
          <nav>
            <NavLink href="/portal" exact>Overview</NavLink>
            <NavLink href="/portal/requests">Requests</NavLink>
            <NavLink href="/portal/activity">Work log</NavLink>
            {me.role === 'client_admin' && <NavLink href="/portal/team">Your team</NavLink>}
          </nav>
          <div className="topbar__right">
            <NavLink href="/account">{me.name}</NavLink>
            <form action={logout}><button className="btn btn--ghost btn--sm">Sign out</button></form>
            <ThemeSwitch />
          </div>
        </div>
      </header>
      <main className="portal-main">{children}</main>
    </>
  );
}
