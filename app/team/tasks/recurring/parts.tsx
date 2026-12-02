import { ActionForm, SubmitButton } from '@/components/forms';
import { todayISO } from '@/lib/format';
import { PRIORITIES, priorityLabel } from '@/lib/labels';
import { FREQUENCIES, LEAD_OPTIONS, dayStr, frequencyLabel, leadLabel, type Schedule } from '@/lib/recurring';
import { saveSchedule } from './actions';

type Option = { id: number; name: string };

export function ScheduleForm({ schedule, staff, clients, defaults = {} }: {
  schedule?: Schedule; staff: Option[]; clients: Option[]; defaults?: { clientId?: number; assigneeId?: number };
}) {
  const s = schedule;
  return (
    <ActionForm action={saveSchedule} reset={false}>
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="field">
        <label htmlFor="title">Task</label>
        <input id="title" name="title" required maxLength={160} defaultValue={s?.title} placeholder="e.g. Check backups and update plugins" />
      </div>
      <div className="field">
        <label htmlFor="description">Notes or checklist</label>
        <textarea id="description" name="description" rows={4} defaultValue={s?.description} placeholder="Copied into each task. Link the wiki procedure here." />
      </div>
      <div className="fields3">
        <div className="field">
          <label htmlFor="frequency">Repeats</label>
          <select id="frequency" name="frequency" defaultValue={s?.frequency ?? 'monthly'}>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{frequencyLabel[f]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="nextDue">Next due</label>
          <input id="nextDue" name="nextDue" type="date" required defaultValue={s ? dayStr(s.next_due) : todayISO()} />
          <span className="hint">Monthly tasks repeat on this day of the month.</span>
        </div>
        <div className="field">
          <label htmlFor="leadDays">Put it on the board</label>
          <select id="leadDays" name="leadDays" defaultValue={s?.lead_days ?? 3}>
            {LEAD_OPTIONS.map((n) => <option key={n} value={n}>{leadLabel(n)}</option>)}
          </select>
        </div>
      </div>
      <div className="fields3">
        <div className="field">
          <label htmlFor="assigneeId">Assigned to</label>
          <select id="assigneeId" name="assigneeId" defaultValue={s ? (s.assignee_id ?? '') : (defaults.assigneeId ?? '')}>
            <option value="">Nobody (anyone can take it)</option>
            {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="clientId">Client</label>
          <select id="clientId" name="clientId" defaultValue={s ? (s.client_id ?? '') : (defaults.clientId ?? '')}>
            <option value="">Internal (no client)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="priority">Priority</label>
          <select id="priority" name="priority" defaultValue={s?.priority ?? 'normal'}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
          </select>
        </div>
      </div>
      <label className="check"><input type="checkbox" name="showToClient" defaultChecked={s?.show_to_client ?? true} /> When each one is done, show it in the client&rsquo;s work log (client tasks only)</label>
      <div><SubmitButton pending="Saving…">{s ? 'Save changes' : 'Create recurring task'}</SubmitButton></div>
    </ActionForm>
  );
}
