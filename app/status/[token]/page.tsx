import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BrandMark } from '@/components/Brand';
import { StatusBoard } from '@/components/StatusBoard';
import { fmtDateTime } from '@/lib/format';
import { clientForStatusToken, statusBoard } from '@/lib/status';

// A client's public status page, for their own customers. No sign-in: the unguessable token in the address is the
// key, and it's off unless staff or the client admin turn it on (lib/status.ts). It shows site names and up/down
// history only, never addresses, error details or anything else from Hub.

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await clientForStatusToken((await params).token);
  return { title: { absolute: c ? `${c.name} status` : 'Status page' }, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

export default async function PublicStatus({ params }: Props) {
  const c = await clientForStatusToken((await params).token);
  if (!c) notFound();
  const data = await statusBoard(c.id);

  return (
    <main className="status-public">
      <header className="status-public__head">
        <h1>{c.name} status</h1>
        <span className="small faint">Updated {fmtDateTime(new Date())}</span>
      </header>
      {data.sites.length === 0
        ? <div className="card"><div className="empty">No sites are listed here yet.</div></div>
        : <StatusBoard data={data} />}
      <footer className="status-public__foot small faint">
        <span className="row" style={{ justifyContent: 'center', gap: 6 }}><BrandMark size={16} className="" /> Monitored by BeamX Solutions</span>
      </footer>
    </main>
  );
}
