import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, QuickForm, SubmitButton } from '@/components/forms';
import { PageHead, TaskStatusBadge } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { staffPage } from '@/lib/auth';
import { fmtDateTime, todayISO } from '@/lib/format';
import { timeTrackingOn } from '@/lib/settings';
import { getTimer, listEntries, taskMinutes } from '@/lib/time';
import { TaskTime } from '../../time/parts';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { planOptions } from '@/lib/milestones';
import { listRequestsForTeam } from '@/lib/requests';
import { getTask } from '@/lib/tasks';
import { listStaff } from '@/lib/users';
import { deleteTaskAction, updateTaskAction } from '../actions';
import { TaskFields } from '../TaskFields';

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await staffPage();
  const id = Number((await params).id);
  const task = Number.isInteger(id) ? await getTask(id) : null;
  if (!task) notFound();
  const [staff, clients, openRequests, timeEntries, timeTotal, timer, timeOn, plans] = await Promise.all([
    listStaff(), clientOptions(), listRequestsForTeam({ statuses: OPEN_REQUEST_STATUSES }),
    listEntries({ taskId: id, limit: 20 }), taskMinutes(id), getTimer(me.id), timeTrackingOn(), planOptions(task.project_id),
  ]);
  // Keep the task's current request in the list even if it has since been closed.
  const requests = task.request_id && !openRequests.some((r) => r.id === task.request_id)
    ? [{ id: task.request_id, title: task.request_title ?? 'Request', client_name: task.client_name ?? '' }, ...openRequests]
    : openRequests;
  // Keep paused assignees selectable so saving does not silently unassign them.
  const staffOptions = staff.filter((s) => s.active || task.assignee_ids.includes(s.id));

  return (
    <div className="narrow-form">
      <PageHead
        title={task.title}
        crumbs={<><Link href="/team/tasks">Tasks</Link> / #{task.id}{task.project_id && <> · <Link href={`/team/projects/${task.project_id}`}>{task.project_name}</Link>{task.milestone_name && <> → {task.milestone_name}</>}</>}</>}
        sub={<>
          {task.schedule_id
            ? <>Made by a <Link href={`/team/tasks/recurring/${task.schedule_id}`}>recurring task</Link> · {fmtDateTime(task.created_at)}</>
            : <>Created by {task.creator_name ?? 'a former user'} · {fmtDateTime(task.created_at)}</>}
          {task.completed_at && <> · finished by {task.completer_name ?? 'a former user'} {fmtDateTime(task.completed_at)}</>}
        </>}
      >
        <TaskStatusBadge status={task.status} />
      </PageHead>
      <div className="card" style={{ maxWidth: 820 }}>
        <div className="card__body">
          <ActionForm action={updateTaskAction} reset={false}>
            <input type="hidden" name="id" value={task.id} />
            <TaskFields task={task} staff={staffOptions} clients={clients} requests={requests} plans={plans} />
            <div><SubmitButton pending="Saving…">Save changes</SubmitButton></div>
          </ActionForm>
        </div>
      </div>
      {timeOn && <div style={{ marginTop: 16 }}>
        <TaskTime taskId={task.id} entries={timeEntries} total={timeTotal} timer={timer} today={todayISO()} />
      </div>}
      <div style={{ marginTop: 16, maxWidth: 820 }} className="row row--between">
        {task.request_id ? <Link href={`/team/requests/${task.request_id}`}>Open request #{task.request_id}</Link> : <span />}
        <QuickForm action={deleteTaskAction}>
          <input type="hidden" name="id" value={task.id} />
          <ConfirmButton confirm="Delete this task for good?">Delete task</ConfirmButton>
        </QuickForm>
      </div>
    </div>
  );
}
