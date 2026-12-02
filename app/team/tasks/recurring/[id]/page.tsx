import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { PageHead, TaskStatusBadge } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDayYear } from '@/lib/format';
import type { TaskStatus } from '@/lib/labels';
import { frequencyLabel, getSchedule, leadLabel, tasksFromSchedule } from '@/lib/recurring';
import { listStaff } from '@/lib/users';
import { manageSchedule } from '../actions';
import { ScheduleForm } from '../parts';

export const metadata = { title: 'Recurring task' };

export default async function SchedulePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  await staffPage();
  const id = Number((await params).id);
  const s = Number.isInteger(id) && id > 0 ? await getSchedule(id) : null;
  if (!s) notFound();
  const { saved } = await searchParams;
  const [staff, clients, tasks] = await Promise.all([listStaff(), clientOptions(), tasksFromSchedule(s.id)]);
  const op = (o: string, label: string) => (
    <ActionForm action={manageSchedule} reset={false} className="row">
      <input type="hidden" name="id" value={s.id} />
      <input type="hidden" name="op" value={o} />
      {o === 'delete' ? <ConfirmButton confirm="Delete this recurring task? Tasks it already made stay on the board.">{label}</ConfirmButton>
        : <SubmitButton className="btn btn--ghost btn--sm">{label}</SubmitButton>}
    </ActionForm>
  );
  return (
    <>
      <PageHead title={s.title} crumbs={<><Link href="/team/tasks">Tasks</Link> / <Link href="/team/tasks/recurring">Recurring</Link></>}
        sub={`${frequencyLabel[s.frequency]} · next due ${fmtDayYear(s.next_due)}, on the board ${leadLabel(s.lead_days).toLowerCase()}${s.client_name ? ` · ${s.client_name}` : ''}`}>
        {s.paused_at && <span className="badge badge--grey">Paused</span>}
      </PageHead>
      {saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>{saved === 'task' ? 'Saved. The first task is due soon, so it is on the board now.' : 'Saved.'}</p>}
      <div className="grid2">
        <div className="card">
          <div className="card__head"><h2>Edit</h2></div>
          <div className="card__body"><ScheduleForm schedule={s} staff={staff.filter((u) => u.active || u.id === s.assignee_id)} clients={clients} /></div>
        </div>
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Tasks it made</h2></div>
            {tasks.length === 0 ? <div className="empty">None yet. The first appears {leadLabel(s.lead_days).toLowerCase()} {fmtDayYear(s.next_due)}.</div> : (
              <ul className="list">
                {tasks.map((t) => (
                  <li key={t.id} className="row row--between">
                    <Link href={`/team/tasks/${t.id}`} className="item-title">{t.due_on ? `Due ${fmtDayYear(t.due_on)}` : t.title}</Link>
                    <TaskStatusBadge status={t.status as TaskStatus} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <div className="card__body stack">
              <p className="small muted" style={{ margin: 0 }}>{s.paused_at ? 'Paused: no new tasks are made.' : 'Pause it while a client is on hold. Deleting keeps the tasks it already made.'}</p>
              {op(s.paused_at ? 'resume' : 'pause', s.paused_at ? 'Resume' : 'Pause')}
              {op('delete', 'Delete')}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
