import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="auth">
      <div className="card auth__card">
        <h1>Not found</h1>
        <p className="muted" style={{ margin: '6px 0 16px' }}>This page does not exist, or you do not have access to it.</p>
        <Link href="/" className="btn">Go to Relay</Link>
      </div>
    </main>
  );
}
