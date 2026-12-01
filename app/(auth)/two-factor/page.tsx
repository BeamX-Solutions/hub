import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { Brand } from '@/components/Brand';
import { CodeInput } from '@/components/CodeInput';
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
    <AuthShell>
      <Brand sub="BeamX Solutions" />
      <h1>Enter your code</h1>
      <p className="muted">Open your authenticator app and type the 6-digit code.</p>
      <ActionForm action={verifyTwoFactor} reset={false}>
        <input type="hidden" name="next" value={next ?? ''} />
        <CodeInput />
        <SubmitButton pending="Checking…">Continue</SubmitButton>
      </ActionForm>
      <p className="small muted" style={{ marginTop: 18, textAlign: 'center' }}>
        Signing in as {user.name} · <Link href="/login">Not you?</Link>
      </p>
    </AuthShell>
  );
}
