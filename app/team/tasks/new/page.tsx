import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { listRequestsForTeam } from '@/lib/requests';
import { listStaff } from '@/lib/users';
import { createTaskAction } from '../actions';
import { TaskFields } from '../TaskFields';

export const metadata = { title: 'New task' };

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ client?: string; status?: string }> }) {
  const me = await staffPage();
  const { client, status } = await searchParams;
  const [staff, clients, requests] = await Promise.all([listStaff(), clientOptions(), listRequestsForTeam({ statuses: OPEN_REQUEST_STATUSES })]);
  return (
    <div className="narrow-form">
      <PageHead title="New task" crumbs={<Link href="/team/tasks">Tasks</Link>} />
      <div className="card" style={{ maxWidth: 820 }}>
        <div className="card__body">
          <ActionForm action={createTaskAction}>
            <TaskFields
              staff={staff.filter((s) => s.active)}
              clients={clients}
              requests={requests}
              defaults={{ clientId: Number(client) || undefined, assigneeId: me.id, status }}
            />
            <div className="row">
              <SubmitButton pending="Saving…">Add task</SubmitButton>
              <SubmitButton className="btn btn--ghost" name="another" value="1" pending="Saving…">Add and create another</SubmitButton>
            </div>
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
