import Link from 'next/link';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { AuthShell } from '@/components/AuthShell';
import { Brand } from '@/components/Brand';
import { CodeInput } from '@/components/CodeInput';
import { Steps } from '@/components/ui';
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
    <AuthShell>
      <Brand sub="BeamX Solutions" />
      <h1>Set up two-step sign-in</h1>
      <p className="muted">
        Add a second step so only you can sign in, even if your password leaks. It takes a minute, and you only do it once.
      </p>
      <Steps steps={['Install', 'Scan', 'Confirm']} current={2} />
      <section className="setup-step">
        <h2>1. Install an authenticator app</h2>
        <p className="small muted">Google Authenticator, Microsoft Authenticator, 1Password, or any other authenticator app on your phone.</p>
      </section>
      <section className="setup-step">
        <h2>2. Scan the QR code</h2>
        <div className="setup-qr">
          <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} role="img" aria-label="QR code for your authenticator app" />
          <div className="small muted">
            Point your authenticator app&rsquo;s scanner at this code.
            <details className="disclosure" style={{ marginTop: 8 }}>
              <summary><span className="btn btn--link">Can&rsquo;t scan it?</span></summary>
              <p className="small">Choose &ldquo;enter a setup key&rdquo; in the app and type:</p>
              <p className="mono secret-key key-chip">{secret.match(/.{1,4}/g)?.join(' ')}</p>
            </details>
          </div>
        </div>
      </section>
      <section className="setup-step">
        <h2>3. Enter the 6-digit code</h2>
        <ActionForm action={confirmTwoFactorSetup} reset={false}>
          <CodeInput allowRecovery={false} autoFocus={false} />
          <div><SubmitButton pending="Checking…">Turn on and continue</SubmitButton></div>
        </ActionForm>
      </section>
      <p className="small muted" style={{ marginTop: 18 }}>
        Setting up {user.name} · <Link href="/login">Not you?</Link>
      </p>
    </AuthShell>
  );
}
