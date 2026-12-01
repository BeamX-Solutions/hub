import Link from 'next/link';
import { Brand } from '@/components/Brand';

export default function NotFound() {
  return (
    <main className="center-page">
      <div className="card center-page__card">
        <Brand sub="BeamX Solutions" />
        <h1>Page not found</h1>
        <p className="muted" style={{ margin: '6px 0 18px' }}>This page doesn&rsquo;t exist, or you don&rsquo;t have access to it.</p>
        <Link href="/" className="btn">Go to Hub</Link>
      </div>
    </main>
  );
}
