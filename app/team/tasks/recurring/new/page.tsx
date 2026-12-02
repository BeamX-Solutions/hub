import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { listStaff } from '@/lib/users';
import { ScheduleForm } from '../parts';

export const metadata = { title: 'New recurring task' };

export default async function NewSchedulePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const me = await staffPage();
  const { client } = await searchParams;
  const [staff, clients] = await Promise.all([listStaff(), clientOptions()]);
  return (
    <div className="narrow-form">
      <PageHead title="New recurring task" crumbs={<><Link href="/team/tasks">Tasks</Link> / <Link href="/team/tasks/recurring">Recurring</Link></>} />
      <div className="card" style={{ maxWidth: 820 }}>
        <div className="card__body">
          <ScheduleForm staff={staff.filter((s) => s.active)} clients={clients}
            defaults={{ clientId: /^\d+$/.test(client ?? '') ? Number(client) : undefined, assigneeId: me.id }} />
        </div>
      </div>
    </div>
  );
}
