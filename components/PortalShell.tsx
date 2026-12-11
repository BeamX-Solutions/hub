import { BackLink } from './BackLink';
import { Brand } from './Brand';
import { NavLink } from './NavLink';
import { ThemeSwitch } from './ThemeSwitch';
import { logout } from '@/app/(auth)/actions';
import { exitClientView } from '@/app/team/clients/actions';
import type { Session } from '@/lib/auth';
import { NavProgress } from './NavProgress';

/**
 * Top-bar layout for the client side of Hub. For staff using "View as client" it adds a banner, hides the client's
 * account links and switches every form off (a disabled fieldset), since nothing can be sent from a preview.
 */
export function PortalShell({ me, children }: { me: Session; children: React.ReactNode }) {
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <NavProgress />
      {me.preview && (
        <div className="preview-bar" role="status">
          <span>
            <strong>Viewing as {me.clientName}.</strong> This is what their team sees in Hub. Buttons and forms are switched off.
            {me.preview.clientStatus === 'archived' && ' This client is archived, so its people cannot sign in.'}
          </span>
          <form action={exitClientView}>
            <input type="hidden" name="back" value={`/team/clients/${me.clientId}`} />
            <button className="btn btn--sm">Back to the team side</button>
          </form>
        </div>
      )}
      <header className="topbar">
        <div className="topbar__inner">
          <Brand href="/portal" sub={me.clientName ?? undefined} />
          <nav className="topbar__nav" aria-label="Main">
            <NavLink href="/portal" exact className="topnav-link">Overview</NavLink>
            <NavLink href="/portal/requests" className="topnav-link">Requests</NavLink>
            <NavLink href="/portal/projects" className="topnav-link">Projects</NavLink>
            <NavLink href="/portal/activity" className="topnav-link">Work log</NavLink>
            <NavLink href="/portal/status" className="topnav-link">Status</NavLink>
            <NavLink href="/portal/reports" className="topnav-link">Reports</NavLink>
            <NavLink href="/portal/invoices" className="topnav-link">Invoices</NavLink>
            {me.role === 'client_admin' && <NavLink href="/portal/team" className="topnav-link">Your team</NavLink>}
          </nav>
          <div className="topbar__right">
            {!me.preview && <NavLink href="/account" className="topbar__link">{me.name}</NavLink>}
            {!me.preview && <form action={logout}><button className="topbar__link topbar__btn">Sign out</button></form>}
            <ThemeSwitch />
          </div>
        </div>
      </header>
      <main className="portal-main" id="main" tabIndex={-1}><BackLink />{me.preview ? <fieldset disabled className="preview-lock">{children}</fieldset> : children}</main>
    </>
  );
}
