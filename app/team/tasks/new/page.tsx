import Link from 'next/link';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { planOptions } from '@/lib/milestones';
import { listRequestsForTeam } from '@/lib/requests';
import { listStaff } from '@/lib/users';
import { createTaskAction } from '../actions';
import { TaskFields } from '../TaskFields';

export const metadata = { title: 'New task' };

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<{ client?: string; status?: string; project?: string; milestone?: string }> }) {
  const me = await staffPage();
  const { client, status, project, milestone } = await searchParams;
  const [staff, clients, requests, plans] = await Promise.all([listStaff(), clientOptions(), listRequestsForTeam({ statuses: OPEN_REQUEST_STATUSES }), planOptions()]);
  // Opened from a project page: that project (or milestone) is chosen, and saving goes back to the project.
  const fromProject = plans.find((p) => p.project_id === Number(project));
  const plan = fromProject
    ? (fromProject.milestones.some((m) => m.id === Number(milestone)) ? `m:${Number(milestone)}` : `p:${fromProject.project_id}`)
    : undefined;
  return (
    <div className="narrow-form">
      <PageHead title="New task" crumbs={fromProject
        ? <><Link href={`/team/clients/${fromProject.client_id}`}>{fromProject.client_name}</Link> / <Link href={`/team/projects/${fromProject.project_id}`}>{fromProject.project_name}</Link></>
        : <Link href="/team/tasks">Tasks</Link>} />
      <div className="card" style={{ maxWidth: 820 }}>
        <div className="card__body">
          <ActionForm action={createTaskAction}>
            {fromProject && <input type="hidden" name="back" value={`/team/projects/${fromProject.project_id}`} />}
            <TaskFields
              staff={staff.filter((s) => s.active)}
              clients={clients}
              requests={requests}
              plans={plans}
              defaults={{ clientId: fromProject?.client_id ?? (Number(client) || undefined), assigneeId: me.id, status, plan }}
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
