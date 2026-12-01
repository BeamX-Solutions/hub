import { redirect } from 'next/navigation';
import { ActionForm, PasswordInput, SubmitButton } from '@/components/forms';
import { PortalShell } from '@/components/PortalShell';
import { TeamShell } from '@/components/TeamShell';
import { PageHead } from '@/components/ui';
import { getSession } from '@/lib/auth';
import { roleLabel } from '@/lib/labels';
import { fmtDate } from '@/lib/format';
import { twoFactorStatus } from '@/lib/twofactor';
import { MIN_PASSWORD } from '@/lib/users';
import { changeOwnPassword } from '../(auth)/actions';
import { createRecoveryCodes } from './actions';

export const metadata = { title: 'Account' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ twofactor?: string }> }) {
  const me = await getSession();
  if (!me) redirect('/login');
  const justEnabled = (await searchParams).twofactor === 'new';
  const staff = me.kind === 'staff';
  const { since: twoFactorSince, codesLeft } = staff ? await twoFactorStatus(me.id) : { since: null, codesLeft: 0 };
  const Shell = me.kind === 'staff' ? TeamShell : PortalShell;
  return (
    <Shell me={me}><div className="narrow-form">
      <PageHead title="Your account" sub={`${me.email} · ${roleLabel[me.role]}${me.clientName ? ` at ${me.clientName}` : ''}`} />
      {staff && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card__head"><h2>Two-step sign-in</h2></div>
          <div className="card__body stack">
            {justEnabled && codesLeft === 0 && (
              <p className="notice">Two-step sign-in is on. One more thing: create your recovery codes below, so you can still get in if you lose your phone.</p>
            )}
            <p className="row" style={{ margin: 0 }}>
              <span className="badge badge--green">On</span>
              <span className="small muted">{codesLeft} recovery code{codesLeft === 1 ? '' : 's'} left</span>
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              On{twoFactorSince ? ` since ${fmtDate(twoFactorSince)}` : ''}. You enter a code from your authenticator app each time you sign in.
              To move to a new phone, ask an admin to reset it, then set it up again when you next sign in.
            </p>
            <p className="small" style={{ margin: 0 }}>
              {codesLeft === 0
                ? <strong>You have no recovery codes. Create some now.</strong>
                : `Recovery codes left: ${codesLeft}.${codesLeft <= 3 ? ' Running low: create a new set.' : ''}`}
            </p>
            <ActionForm action={createRecoveryCodes}>
              <div>
                <SubmitButton className={codesLeft === 0 ? 'btn' : 'btn btn--ghost'} pending="Creating…">
                  {codesLeft === 0 ? 'Create recovery codes' : 'Replace recovery codes'}
                </SubmitButton>
              </div>
            </ActionForm>
          </div>
        </div>
      )}
      <div className="card" >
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
    </div></Shell>
  );
}
