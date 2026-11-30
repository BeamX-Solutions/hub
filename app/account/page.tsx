import { redirect } from 'next/navigation';
import { ActionForm, PasswordInput, SubmitButton } from '@/components/forms';
import { PortalShell } from '@/components/PortalShell';
import { TeamShell } from '@/components/TeamShell';
import { PageHead } from '@/components/ui';
import { getSession } from '@/lib/auth';
import { roleLabel } from '@/lib/labels';
import { MIN_PASSWORD } from '@/lib/users';
import { changeOwnPassword } from '../(auth)/actions';

export const metadata = { title: 'Account' };

export default async function AccountPage() {
  const me = await getSession();
  if (!me) redirect('/login');
  const Shell = me.kind === 'staff' ? TeamShell : PortalShell;
  return (
    <Shell me={me}>
      <PageHead title="Your account" sub={`${me.email} · ${roleLabel[me.role]}${me.clientName ? ` at ${me.clientName}` : ''}`} />
      <div className="card" style={{ maxWidth: 480 }}>
        <div className="card__head"><h2>Change password</h2></div>
        <div className="card__body">
          <ActionForm action={changeOwnPassword}>
            <div className="field">
              <label htmlFor="current">Current password</label>
              <PasswordInput id="current" name="current" />
            </div>
            <div className="field">
              <label htmlFor="password">New password</label>
              <PasswordInput id="password" autoComplete="new-password" minLength={MIN_PASSWORD} />
              <span className="hint">At least {MIN_PASSWORD} characters.</span>
            </div>
            <div className="field">
              <label htmlFor="confirm">Type the new password again</label>
              <PasswordInput id="confirm" name="confirm" autoComplete="new-password" minLength={MIN_PASSWORD} />
            </div>
            <div><SubmitButton pending="Saving…">Change password</SubmitButton></div>
          </ActionForm>
        </div>
      </div>
    </Shell>
  );
}
