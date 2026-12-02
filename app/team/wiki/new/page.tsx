import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { sections, TEMPLATES } from '@/lib/wiki';
import { WikiForm } from '../parts';

export const metadata = { title: 'New wiki page' };

export default async function NewWikiPage({ searchParams }: { searchParams: Promise<{ template?: string; title?: string; client?: string }> }) {
  await staffPage();
  const sp = await searchParams;
  const t = sp.template && Object.hasOwn(TEMPLATES, sp.template) ? TEMPLATES[sp.template] : null;
  const [clients, secs] = await Promise.all([clientOptions(), sections()]);
  const keep = (template?: string) => {
    const q = new URLSearchParams({ ...(template && { template }), ...(sp.title && { title: sp.title }), ...(sp.client && { client: sp.client }) }).toString();
    return q ? `/team/wiki/new?${q}` : '/team/wiki/new';
  };
  return (
    <div className="narrow-form">
      <PageHead title="New wiki page" crumbs={<Link href="/team/wiki">Wiki</Link>} sub="Procedures, how-tos and notes for the team. Clients never see the wiki." />
      <nav className="tabs" aria-label="Start from">
        <Link href={keep()} className="tab" aria-current={!t ? 'page' : undefined}>Blank page</Link>
        {Object.entries(TEMPLATES).map(([k, v]) => (
          <Link key={k} href={keep(k)} className="tab" aria-current={t === v ? 'page' : undefined}>{v.label}</Link>
        ))}
      </nav>
      <div className="card">
        <div className="card__body">
          <WikiForm key={sp.template ?? 'blank'} clients={clients} sections={secs}
            initial={{ title: sp.title?.slice(0, 160), section: t?.section, body: t?.body, clientId: /^\d+$/.test(sp.client ?? '') ? Number(sp.client) : null }} />
        </div>
      </div>
    </div>
  );
}
