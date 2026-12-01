import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { projectOptions } from '@/lib/vault';
import { RenewalForm } from '../parts';

export const metadata = { title: 'Add renewal' };

export default async function NewRenewalPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const [clients, projects] = await Promise.all([clientOptions(), projectOptions()]);
  return (
    <div className="narrow-form">
      <PageHead title="Add a renewal" crumbs={<Link href="/team/renewals">Renewals</Link>}
        sub="A domain, SSL certificate, hosting plan or anything else with an expiry date." />
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card__body">
          <RenewalForm clients={clients} projects={projects} defaultClientId={/^\d+$/.test(client ?? '') ? Number(client) : null} />
        </div>
      </div>
    </div>
  );
}
