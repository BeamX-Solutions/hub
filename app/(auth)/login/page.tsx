import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Brand } from '@/components/Brand';
import { ActionForm, PasswordInput, SubmitButton } from '@/components/forms';
import { getSession } from '@/lib/auth';
import { homeFor } from '@/lib/session';
import { login } from '../actions';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const s = await getSession();
  if (s) redirect(homeFor(s.kind));
  const { next } = await searchParams;
  return (
    <main className="auth">
      <div className="card auth__card">
        <Brand sub="BeamX Solutions" />
        <h1>Sign in</h1>
        <p className="muted">For BeamX clients and team members.</p>
        <ActionForm action={login} reset={false}>
          <input type="hidden" name="next" value={next ?? ''} />
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <PasswordInput id="password" />
          </div>
          <SubmitButton pending="Signing in…">Sign in</SubmitButton>
        </ActionForm>
        <p className="small" style={{ marginTop: 16 }}>
          <Link href="/forgot-password">Forgot your password?</Link>
        </p>
      </div>
    </main>
  );
}
