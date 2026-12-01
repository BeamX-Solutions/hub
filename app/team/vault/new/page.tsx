import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { projectOptions } from '@/lib/vault';
import { CredentialForm } from '../CredentialForm';

export const metadata = { title: 'Add login' };

export default async function NewCredentialPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const [clients, projects] = await Promise.all([clientOptions(), projectOptions()]);
  const defaultClientId = /^\d+$/.test(client ?? '') ? Number(client) : null;
  return (
    <div className="narrow-form">
      <PageHead title="Add a login" crumbs={<Link href="/team/vault">Vault</Link>}
        sub="The password, 2FA key and notes are encrypted. Only the team can see this, and only by revealing it." />
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card__body">
          <CredentialForm clients={clients} projects={projects} defaultClientId={defaultClientId} />
        </div>
      </div>
    </div>
  );
}
