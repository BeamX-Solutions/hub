import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { todayISO } from '@/lib/format';
import { PlanForm } from '../parts';

export const metadata = { title: 'New plan' };

export default async function NewPlanPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  await staffPage();
  const { client } = await searchParams;
  const clients = await clientOptions();
  return (
    <div className="narrow-form">
      <PageHead title="New plan" crumbs={<><Link href="/team/invoices">Invoices</Link> / <Link href="/team/invoices/plans">Plans</Link></>}
        sub="Hub makes the invoice on each invoice date. By default it's a draft for the team to check and send." />
      <div className="card" style={{ maxWidth: 820 }}>
        <div className="card__body">
          <PlanForm clients={clients} today={todayISO()} defaultClientId={/^\d+$/.test(client ?? '') ? Number(client) : null} />
        </div>
      </div>
    </div>
  );
}
