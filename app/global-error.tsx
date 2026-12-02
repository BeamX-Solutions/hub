'use client';

/** Last-resort page if the root layout itself fails. It has to bring its own html and body. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-GB">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: '48px 16px', textAlign: 'center', color: '#1d2433' }}>
        <h1>Something went wrong</h1>
        <p>Sorry, Hub didn&rsquo;t load properly. The BeamX team has been told automatically.</p>
        <button onClick={() => reset()} style={{ padding: '10px 16px', borderRadius: 7, border: 0, background: '#0f5ae0', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Try again</button>
        {error.digest && <p style={{ fontSize: 12, color: '#6b7280', marginTop: 20 }}>Reference: {error.digest}</p>}
      </body>
    </html>
  );
}
