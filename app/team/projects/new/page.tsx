import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { adminPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { listTemplates } from '@/lib/plan-templates';
import { NewProjectForm } from '../NewProjectForm';

export const metadata = { title: 'Add project' };

/** Adding a project: admins only. It can be one of BeamX's own or a client's. */
export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  await adminPage();
  const [clients, templates, { client }] = await Promise.all([clientOptions(), listTemplates(), searchParams]);
  const chosen = clients.find((c) => String(c.id) === client);

  return (
    <div className="narrow-form">
      <PageHead title="Add project" crumbs={<Link href="/team/projects">Projects</Link>}
        sub="A client's site or app, or one of BeamX's own. You can add its plan once it's made." />
      <div className="card">
        <div className="card__body">
          {chosen
            ? <><p className="small muted" style={{ marginBottom: 12 }}>For {chosen.name}.</p><NewProjectForm templates={templates} clientId={chosen.id} open /></>
            : <NewProjectForm templates={templates} clients={clients} />}
        </div>
      </div>
    </div>
  );
}
