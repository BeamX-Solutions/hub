import Link from 'next/link';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { Brand } from '@/components/Brand';
import { ActionForm, SubmitButton } from '@/components/forms';
import { getPendingUser } from '@/lib/auth';
import { otpauthUrl } from '@/lib/totp';
import { startTotpSetup } from '@/lib/twofactor';
import { confirmTwoFactorSetup } from '../../actions';

export const metadata = { title: 'Set up two-step sign-in' };

export default async function TwoFactorSetupPage() {
  const user = await getPendingUser();
  if (!user) redirect('/login');
  if (user.totp_enabled) redirect('/two-factor');
  const secret = await startTotpSetup(user.id);
  if (!secret) redirect('/two-factor');
  // Generated on the server from our own secret, so it is safe to inline.
  const qr = await QRCode.toString(otpauthUrl(secret, user.email), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });

  return (
    <main className="auth">
      <div className="card auth__card">
        <Brand sub="BeamX Solutions" />
        <h1>Set up two-step sign-in</h1>
        <p className="muted">
          Team accounts need a code from your phone as well as your password. It takes a minute, and you only do it once.
        </p>
        <ol className="steps">
          <li>
            Install an authenticator app if you don&rsquo;t have one: Google Authenticator, Microsoft Authenticator,
            1Password or similar.
          </li>
          <li>
            In the app, add an account and scan this code:
            <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} role="img" aria-label="QR code for your authenticator app" />
            <details className="disclosure">
              <summary className="small"><span className="btn btn--link">Can&rsquo;t scan it?</span></summary>
              <p className="small">Choose &ldquo;enter a setup key&rdquo; in the app and type:</p>
              <p className="mono secret-key">{secret.match(/.{1,4}/g)?.join(' ')}</p>
            </details>
          </li>
          <li>Enter the 6-digit code the app now shows for Hub.</li>
        </ol>
        <ActionForm action={confirmTwoFactorSetup} reset={false}>
          <div className="field">
            <label htmlFor="code">Code from the app</label>
            <input
              id="code" name="code" required autoComplete="one-time-code" inputMode="numeric"
              pattern="\d{3}\s?\d{3}" maxLength={7} className="code-input" spellCheck={false}
            />
          </div>
          <SubmitButton pending="Checking…">Turn on and continue</SubmitButton>
        </ActionForm>
        <p className="small" style={{ marginTop: 16 }}>
          Setting up {user.email}. <Link href="/login">Not you?</Link>
        </p>
      </div>
    </main>
  );
}
