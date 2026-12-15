'use client';
import Link from 'next/link';
import { unstable_isUnrecognizedActionError } from 'next/navigation';
import { useEffect } from 'react';

/** Shown when a page fails. Server errors are already recorded; errors that happened in the browser are reported here. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // Any form on a page opened before the latest deploy lands here (its action id is gone): reloading gets the new build.
  const stale = unstable_isUnrecognizedActionError(error as unknown);
  useEffect(() => {
    if (stale) { window.location.reload(); return; }
    if (error.digest) return; // a server error: instrumentation.ts recorded it
    fetch('/api/errors', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: error.message, stack: error.stack, path: window.location.pathname }),
    }).catch(() => {});
  }, [error, stale]);
  if (stale) {
    return (
      <div className="narrow" style={{ padding: '48px 16px', textAlign: 'center' }}>
        <h1>Hub has just been updated</h1>
        <p className="muted">Reloading the page…</p>
      </div>
    );
  }
  return (
    <div className="narrow" style={{ padding: '48px 16px', textAlign: 'center' }}>
      <h1>Something went wrong</h1>
      <p className="muted">Sorry, this page didn&rsquo;t load properly. The BeamX team has been told automatically.</p>
      <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
        <button className="btn" onClick={() => reset()}>Try again</button>
        <Link href="/" className="btn btn--ghost">Go to the start</Link>
      </div>
      {error.digest && <p className="small faint" style={{ marginTop: 20 }}>Reference: {error.digest}</p>}
    </div>
  );
}
