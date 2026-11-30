import { dayISO, fmtDay, todayISO } from '@/lib/format';
import {
  priorityLabel, requestStatusLabel, requestStatusLabelTeam, taskStatusLabel,
  type Priority, type RequestStatus, type TaskStatus,
} from '@/lib/labels';

const requestTone: Record<RequestStatus, string> = {
  new: 'blue', accepted: 'violet', in_progress: 'amber', awaiting_client: 'red', done: 'green', declined: '',
};
const taskTone: Record<TaskStatus, string> = { backlog: '', todo: 'blue', in_progress: 'amber', review: 'violet', done: 'green' };
const priorityTone: Record<Priority, string> = { low: '', normal: '', high: 'amber', urgent: 'red' };

export function RequestStatusBadge({ status, team = false }: { status: RequestStatus; team?: boolean }) {
  return <span className={`badge badge--${requestTone[status]}`}>{(team ? requestStatusLabelTeam : requestStatusLabel)[status]}</span>;
}
export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`badge badge--${taskTone[status]}`}>{taskStatusLabel[status]}</span>;
}
/** Normal priority is the default, so it is not shown unless asked. */
export function PriorityBadge({ priority, showNormal = false }: { priority: Priority; showNormal?: boolean }) {
  if (priority === 'normal' && !showNormal) return null;
  return <span className={`badge badge--plain badge--${priorityTone[priority]}`}>{priorityLabel[priority]}</span>;
}

export function DueDate({ due, done = false }: { due: Date | null; done?: boolean }) {
  if (!due) return null;
  const d = dayISO(due), today = todayISO();
  const late = !done && d < today;
  const cls = done ? '' : late ? 'due--late' : d === today ? 'due--today' : '';
  const label = late ? `Overdue · ${fmtDay(due)}` : d === today ? 'Due today' : `Due ${fmtDay(due)}`;
  return <span className={cls}>{label}</span>;
}

export function Avatar({ name }: { name: string | null }) {
  if (!name) return <span className="avatar" title="Unassigned" style={{ background: 'var(--surface-2)', color: 'var(--faint)' }}>?</span>;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  return <span className="avatar" title={name}>{initials}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function PageHead({ title, sub, crumbs, children }: {
  title: string; sub?: React.ReactNode; crumbs?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {crumbs && <div className="crumbs">{crumbs}</div>}
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}
