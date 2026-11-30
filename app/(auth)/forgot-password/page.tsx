import Link from 'next/link';
import { Brand } from '@/components/Brand';
import { ActionForm, SubmitButton } from '@/components/forms';
import { requestReset } from '../actions';

export const metadata = { title: 'Reset password' };

export default function ForgotPasswordPage() {
  return (
    <main className="auth">
      <div className="card auth__card">
        <Brand sub="BeamX Solutions" />
        <h1>Reset your password</h1>
        <p className="muted">We will email you a link to choose a new one.</p>
        <ActionForm action={requestReset}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="email" required autoFocus />
          </div>
          <SubmitButton pending="Sending…">Send reset link</SubmitButton>
        </ActionForm>
        <p className="small" style={{ marginTop: 16 }}><Link href="/login">Back to sign in</Link></p>
      </div>
    </main>
  );
}
