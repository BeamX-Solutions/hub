import { dayISO, fmtDayYear, fmtHours, todayISO } from '@/lib/format';
import {
  priorityLabel, requestStatusLabel, requestStatusLabelTeam, taskStatusLabel,
  type Priority, type RequestStatus, type TaskStatus,
} from '@/lib/labels';

const requestTone: Record<RequestStatus, string> = {
  new: 'blue', accepted: 'violet', in_progress: 'amber', awaiting_client: 'orange', done: 'green', declined: 'grey',
};
const taskTone: Record<TaskStatus, string> = { backlog: 'grey', todo: 'blue', in_progress: 'amber', review: 'violet', done: 'green' };
const priorityTone: Record<Priority, string> = { low: 'grey', normal: 'grey', high: 'amber', urgent: 'red' };

export function RequestStatusBadge({ status, team = false }: { status: RequestStatus; team?: boolean }) {
  return <span className={`badge badge--${requestTone[status]}`}>{(team ? requestStatusLabelTeam : requestStatusLabel)[status]}</span>;
}
export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`badge badge--${taskTone[status]}`}>{taskStatusLabel[status]}</span>;
}
/** Normal priority is the default, so it is only shown where asked (lists show all four). */
export function PriorityBadge({ priority, showNormal = false }: { priority: Priority; showNormal?: boolean }) {
  if (priority === 'normal' && !showNormal) return null;
  return <span className={`badge badge--${priorityTone[priority]}`}>{priorityLabel[priority]}</span>;
}

/**
 * How long a client has waited for a reply: "No reply 5 h" before the team's first reply, "Waiting 2 d" after.
 * Red once it is past the "reply within" setting. Renders nothing if nobody is waiting.
 */
export function WaitingBadge({ r, limitHours }: { r: { waiting_since: Date | null; team_replied: boolean }; limitHours: number }) {
  if (!r.waiting_since) return null;
  const hours = (Date.now() - new Date(r.waiting_since).getTime()) / 3_600_000;
  const late = hours >= limitHours;
  return (
    <span className={`badge badge--${late ? 'red' : 'grey'} nowrap`}
      title={`${r.team_replied ? "The client's latest message has no reply" : 'Nobody at BeamX has replied yet'}. Hub flags it after ${limitHours} hours.`}>
      {r.team_replied ? 'Waiting' : 'No reply'} {fmtHours(hours)}
    </span>
  );
}

/** "Due today", "Overdue 3 days" (red) or the date. */
export function DueDate({ due, done = false }: { due: Date | null; done?: boolean }) {
  if (!due) return null;
  const d = dayISO(due), today = todayISO();
  const days = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
  if (done || days > 0) return <span className="due">{fmtDayYear(due)}</span>;
  if (days === 0) return <span className="due due--today">Due today</span>;
  return <span className="due due--late">Overdue {-days} day{days === -1 ? '' : 's'}</span>;
}

const avatarColours = ['#02428e', '#008bd8', '#475569', '#6b46c1', '#0f766e', '#b45309'];

/** Initials on a coloured circle. The colour comes from the name, so a person always gets the same one. */
export function Avatar({ name, size = 'sm' }: { name: string | null; size?: 'sm' | 'md' | 'lg' }) {
  if (!name) return <span className={`avatar avatar--${size} avatar--empty`} title="Unassigned">?</span>;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return <span className={`avatar avatar--${size}`} title={name} style={{ background: avatarColours[h % avatarColours.length] }}>{initials}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function PageHead({ title, sub, crumbs, icon, children }: {
  title: string; sub?: React.ReactNode; crumbs?: React.ReactNode; icon?: React.ReactNode; children?: React.ReactNode;
}) {
  const text = (
    <div>
      {crumbs && <div className="crumbs">{crumbs}</div>}
      <h1>{title}</h1>
      {sub && <p className="muted">{sub}</p>}
    </div>
  );
  return (
    <div className="page-head">
      {icon ? <div className="page-head__id">{icon}{text}</div> : text}
      {children && <div className="row">{children}</div>}
    </div>
  );
}

/** Numbered steps, e.g. "1 Client — 2 Details". `current` is 1-based; earlier steps show as done. */
export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="steps-bar" aria-label={`Step ${current} of ${steps.length}`}>
      {steps.map((s, i) => (
        <li key={s} className={i + 1 < current ? 'is-done' : i + 1 === current ? 'is-current' : ''} aria-current={i + 1 === current ? 'step' : undefined}>
          <span className="steps-bar__n">{i + 1}</span>{s}
        </li>
      ))}
    </ol>
  );
}
