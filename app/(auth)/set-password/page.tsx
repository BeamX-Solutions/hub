import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { ActionForm, PasswordInput, SubmitButton } from '@/components/forms';
import { MIN_PASSWORD, peekToken } from '@/lib/users';
import { setPasswordFromLink } from '../actions';

export const metadata = { title: 'Set your password' };

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = '' } = await searchParams;
  const found = await peekToken(token).catch(() => null);

  return (
    <main className="auth">
      <div className="card auth__card">
        <Brand sub="BeamX Solutions" />
        {!found ? (
          <>
            <h1>This link no longer works</h1>
            <p className="muted">It may have expired or already been used.</p>
            <p><Link href="/forgot-password">Send me a new link</Link></p>
          </>
        ) : (
          <>
            <h1>{found.purpose === 'invite' ? `Welcome, ${found.user.name.split(' ')[0]}` : 'Choose a new password'}</h1>
            <p className="muted">
              {found.purpose === 'invite' ? 'Choose a password to finish setting up your account for ' : 'For '}
              <strong>{found.user.email}</strong>.
            </p>
            <ActionForm action={setPasswordFromLink} reset={false}>
              <input type="hidden" name="token" value={token} />
              <div className="field">
                <label htmlFor="password">New password</label>
                <PasswordInput id="password" autoComplete="new-password" minLength={MIN_PASSWORD} />
                <span className="hint">At least {MIN_PASSWORD} characters.</span>
              </div>
              <div className="field">
                <label htmlFor="confirm">Type it again</label>
                <PasswordInput id="confirm" name="confirm" autoComplete="new-password" minLength={MIN_PASSWORD} />
              </div>
              <SubmitButton pending="Saving…">Save and sign in</SubmitButton>
            </ActionForm>
          </>
        )}
      </div>
    </main>
  );
}
