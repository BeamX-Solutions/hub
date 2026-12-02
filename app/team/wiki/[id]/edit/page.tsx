import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { getPage, sections } from '@/lib/wiki';
import { WikiForm } from '../../parts';

export const metadata = { title: 'Edit wiki page' };

export default async function EditWikiPage({ params }: { params: Promise<{ id: string }> }) {
  await staffPage();
  const id = Number((await params).id);
  const page = Number.isInteger(id) && id > 0 ? await getPage(id) : null;
  if (!page) notFound();
  const [clients, secs] = await Promise.all([clientOptions(), sections()]);
  return (
    <div className="narrow-form">
      <PageHead title={`Edit: ${page.title}`} crumbs={<><Link href="/team/wiki">Wiki</Link> / <Link href={`/team/wiki/${page.id}`}>{page.title}</Link></>}
        sub="Every save is kept in the page's history." />
      <div className="card"><div className="card__body"><WikiForm page={page} clients={clients} sections={secs} /></div></div>
    </div>
  );
}
