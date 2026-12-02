import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { projectOptions } from '@/lib/vault';
import { MonitorForm } from '../parts';

export const metadata = { title: 'Monitor a site' };

export default async function NewMonitorPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  await staffPage();
  const { client } = await searchParams;
  const [clients, projects] = await Promise.all([clientOptions(), projectOptions()]);
  return (
    <div className="narrow-form">
      <PageHead title="Monitor a site" crumbs={<Link href="/team/uptime">Uptime</Link>}
        sub="Hub checks it every 5 minutes and emails the team if it goes down." />
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card__body">
          <MonitorForm clients={clients} projects={projects} defaultClientId={/^\d+$/.test(client ?? '') ? Number(client) : null} />
        </div>
      </div>
    </div>
  );
}
