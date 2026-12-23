import { ActionForm, SubmitButton } from '@/components/forms';
import { fmtDuration, type TimeEntry, type Timer } from '@/lib/time';
import { logTime, saveEntry, timerStart, timerStop } from './actions';
import { TimerClock } from './TimerClock';

export type Options = {
  clients: { id: number; name: string }[];
  projects: { id: number; client_id: number | null; name: string }[];
  tasks: { id: number; title: string; client_id: number | null; client_name: string | null }[];
};

/** Client, project and task pickers. Choosing a task is enough: its client is filled in on save. */
function LinkFields({ o, entry, defaults }: { o: Options; entry?: TimeEntry; defaults?: { clientId?: number | null; taskId?: number | null } }) {
  const groups = [{ id: null as number | null, name: 'Internal' }, ...o.clients];
  return (
    <div className="fields3">
      <div className="field">
        <label htmlFor="t-client">Client</label>
        <select id="t-client" name="clientId" defaultValue={entry ? (entry.client_id ?? '') : (defaults?.clientId ?? '')}>
          <option value="">Internal (BeamX)</option>
          {o.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="t-project">Project</label>
        <select id="t-project" name="projectId" defaultValue={entry?.project_id ?? ''}>
          <option value="">—</option>
          {o.projects.some((p) => p.client_id === null) && (
            <optgroup label="Internal (BeamX)">{o.projects.filter((p) => p.client_id === null).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
          )}
          {o.clients.map((c) => {
            const own = o.projects.filter((p) => p.client_id === c.id);
            return own.length ? <optgroup key={c.id} label={c.name}>{own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup> : null;
          })}
        </select>
      </div>
      <div className="field">
        <label htmlFor="t-task">Task</label>
        <select id="t-task" name="taskId" defaultValue={entry ? (entry.task_id ?? '') : (defaults?.taskId ?? '')}>
          <option value="">—</option>
          {groups.map((g) => {
            const own = o.tasks.filter((t) => t.client_id === g.id);
            return own.length ? <optgroup key={g.id ?? 'internal'} label={g.name}>{own.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</optgroup> : null;
          })}
        </select>
      </div>
    </div>
  );
}

/** Log time (new entry), or edit one when `entry` is given. */
export function EntryForm({ o, today, entry, defaults }: {
  o: Options; today: string; entry?: TimeEntry; defaults?: { clientId?: number | null; taskId?: number | null };
}) {
  return (
    <ActionForm action={entry ? saveEntry : logTime} reset={!entry}>
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <div className="fields3">
        <div className="field">
          <label htmlFor="t-duration">How long</label>
          <input id="t-duration" name="duration" required placeholder="1h 30m" defaultValue={entry ? fmtDuration(entry.minutes) : ''} autoComplete="off" />
          <span className="hint">1h 30m, 1:30, 1.5 or 45m</span>
        </div>
        <div className="field">
          <label htmlFor="t-day">Day</label>
          <input id="t-day" name="workedOn" type="date" required defaultValue={entry ? entry.worked_on.toISOString().slice(0, 10) : today} max={today} />
        </div>
        <div className="field" style={{ alignSelf: 'center' }}>
          <label className="check"><input type="checkbox" name="billable" defaultChecked={entry ? entry.billable : true} /> Billable</label>
        </div>
      </div>
      <LinkFields o={o} entry={entry} defaults={defaults} />
      <div className="field">
        <label htmlFor="t-note">What did you do?</label>
        <input id="t-note" name="note" maxLength={500} defaultValue={entry?.note ?? ''} placeholder="e.g. Fixed checkout button on mobile" />
      </div>
      <div><SubmitButton pending="Saving…">{entry ? 'Save changes' : 'Log time'}</SubmitButton></div>
    </ActionForm>
  );
}

/** The running timer with Stop / Discard, or a form to start one. */
export function TimerCard({ timer, o, defaults }: { timer: Timer | null; o: Options; defaults?: { clientId?: number | null; taskId?: number | null } }) {
  if (timer) {
    return (
      <div className="timer timer--running">
        <TimerClock startedAt={timer.started_at.toISOString()} />
        <div className="grow">
          <div className="item-title">{timer.task_title ?? timer.note ?? 'Timer running'}</div>
          <div className="meta"><span>{timer.client_name ?? 'Internal'}</span>{timer.task_title && timer.note && <span>{timer.note}</span>}<span>{timer.billable ? 'Billable' : 'Not billable'}</span></div>
        </div>
        <ActionForm action={timerStop} reset={false} className="row">
          <SubmitButton pending="Stopping…">Stop and log</SubmitButton>
          <SubmitButton className="btn btn--ghost btn--sm" name="discard" value="1" confirm="Throw away this timer without logging it?">Discard</SubmitButton>
        </ActionForm>
      </div>
    );
  }
  return (
    <ActionForm action={timerStart} reset={false}>
      <input type="hidden" name="hasBillable" value="1" />
      <LinkFields o={o} defaults={defaults} />
      <div className="row">
        <input name="note" maxLength={500} placeholder="What are you working on?" aria-label="Note" className="grow" style={{ flex: 1, minWidth: 200 }} />
        <label className="check"><input type="checkbox" name="billable" defaultChecked /> Billable</label>
        <SubmitButton pending="Starting…">Start timer</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** Time card for a task page: total so far, recent entries, a quick log form and the timer. */
export function TaskTime({ taskId, entries, total, timer, today }: {
  taskId: number; entries: TimeEntry[]; total: number; timer: Timer | null; today: string;
}) {
  const onThis = timer?.task_id === taskId;
  return (
    <div className="card">
      <div className="card__head"><h2>Time</h2><span className="small faint">{fmtDuration(total)} logged</span></div>
      {entries.length > 0 && (
        <ul className="list">
          {entries.slice(0, 6).map((e) => (
            <li key={e.id} className="row row--between">
              <span className="grow">{e.note ?? 'Time logged'} <span className="small faint">· {e.user_name}</span></span>
              <span className="time-amount">{fmtDuration(e.minutes)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="card__body stack" style={entries.length ? { borderTop: '1px solid var(--border)' } : undefined}>
        {onThis && timer ? (
          <div className="timer timer--running">
            <TimerClock startedAt={timer.started_at.toISOString()} />
            <span className="grow small muted">Timer running on this task</span>
            <ActionForm action={timerStop} reset={false} className="row"><SubmitButton pending="Stopping…">Stop and log</SubmitButton></ActionForm>
          </div>
        ) : (
          <ActionForm action={timerStart} reset={false} className="row">
            <input type="hidden" name="taskId" value={taskId} />
            <SubmitButton className="btn btn--ghost" pending="Starting…">{timer ? 'Switch timer to this task' : 'Start timer'}</SubmitButton>
          </ActionForm>
        )}
        <ActionForm action={logTime}>
          <input type="hidden" name="taskId" value={taskId} />
          <div className="row">
            <input name="duration" required placeholder="1h 30m" aria-label="How long" style={{ width: 110 }} autoComplete="off" />
            <input name="workedOn" type="date" required defaultValue={today} max={today} aria-label="Day" style={{ width: 'auto' }} />
            <input name="note" maxLength={500} placeholder="What did you do?" aria-label="Note" className="grow" style={{ flex: 1, minWidth: 160 }} />
            <label className="check small"><input type="checkbox" name="billable" defaultChecked /> Billable</label>
            <SubmitButton className="btn btn--ghost" pending="Saving…">Log time</SubmitButton>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
