import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Brand } from '@/components/Brand';
import { ActionForm, SubmitButton } from '@/components/forms';
import { getPendingUser } from '@/lib/auth';
import { verifyTwoFactor } from '../actions';

export const metadata = { title: 'Two-step sign-in' };

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await getPendingUser();
  const { next } = await searchParams;
  if (!user) redirect('/login');
  if (!user.totp_enabled) redirect(`/two-factor/setup${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  return (
    <main className="auth">
      <div className="card auth__card">
        <Brand sub="BeamX Solutions" />
        <h1>Enter your code</h1>
        <p className="muted">Open your authenticator app and enter the 6-digit code for Hub.</p>
        <ActionForm action={verifyTwoFactor} reset={false}>
          <input type="hidden" name="next" value={next ?? ''} />
          <div className="field">
            <label htmlFor="code">Code</label>
            <input
              id="code" name="code" required autoFocus autoComplete="one-time-code" inputMode="numeric"
              maxLength={20} className="code-input" spellCheck={false}
            />
            <span className="hint">Lost your phone? Enter one of your recovery codes instead.</span>
          </div>
          <SubmitButton pending="Checking…">Continue</SubmitButton>
        </ActionForm>
        <p className="small" style={{ marginTop: 16 }}>
          Signing in as {user.email}. <Link href="/login">Not you?</Link>
        </p>
      </div>
    </main>
  );
}
