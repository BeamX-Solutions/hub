import { PRIORITIES, TASK_STATUSES, priorityLabel, taskStatusLabel } from '@/lib/labels';
import { dayISO } from '@/lib/format';
import type { PlanOption } from '@/lib/milestones';
import type { Task } from '@/lib/tasks';

type Option = { id: number; name: string };

/** The fields shared by the new-task and edit-task forms. */
export function TaskFields({ task, staff, clients, requests, plans, defaults = {} }: {
  task?: Task;
  staff: Option[];
  clients: Option[];
  requests: { id: number; title: string; client_name: string }[];
  plans: PlanOption[];
  /** plan: "p:<project id>" or "m:<milestone id>". */
  defaults?: { clientId?: number; assigneeId?: number; status?: string; plan?: string };
}) {
  const assigned = task ? task.assignee_ids : defaults.assigneeId ? [defaults.assigneeId] : [];
  const plan = task ? (task.milestone_id ? `m:${task.milestone_id}` : task.project_id ? `p:${task.project_id}` : '') : defaults.plan ?? '';
  return (
    <>
      <div className="field">
        <label htmlFor="title">Title</label>
        <input id="title" name="title" required maxLength={160} defaultValue={task?.title} placeholder="e.g. Renew SSL certificate for example.com" />
      </div>
      <div className="field">
        <label htmlFor="description">Notes</label>
        <textarea id="description" name="description" rows={4} defaultValue={task?.description} />
      </div>
      <div className="fields3">
        <div className="field">
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={task?.status ?? defaults.status ?? 'todo'}>
            {TASK_STATUSES.map((s) => <option key={s} value={s}>{taskStatusLabel[s]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="priority">Priority</label>
          <select id="priority" name="priority" defaultValue={task?.priority ?? 'normal'}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="dueOn">Due</label>
          <input id="dueOn" name="dueOn" type="date" defaultValue={task?.due_on ? dayISO(task.due_on) : ''} />
        </div>
      </div>
      <fieldset className="access-people">
        <legend className="small muted">Assigned to (tick everyone working on it)</legend>
        {staff.map((s) => (
          <label key={s.id} className="check small">
            <input type="checkbox" name="assigneeIds" value={s.id} defaultChecked={assigned.includes(s.id)} /> {s.name}
          </label>
        ))}
      </fieldset>
      <div className="fields2">
        <div className="field">
          <label htmlFor="clientId">Client</label>
          <select id="clientId" name="clientId" defaultValue={task?.client_id ?? defaults.clientId ?? ''}>
            <option value="">Internal (no client)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="requestId">For request</label>
          <select id="requestId" name="requestId" defaultValue={task?.request_id ?? ''}>
            <option value="">None</option>
            {requests.map((r) => <option key={r.id} value={r.id}>#{r.id} {r.title} ({r.client_name})</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="plan">Project</label>
        <select id="plan" name="plan" defaultValue={plan}>
          <option value="">None</option>
          {plans.map((p) => (
            <optgroup key={p.project_id} label={`${p.client_name ?? 'BeamX'} · ${p.project_name}`}>
              <option value={`p:${p.project_id}`}>{p.project_name} (no milestone)</option>
              {p.milestones.map((m) => <option key={m.id} value={`m:${m.id}`}>{p.project_name} → {m.name}{m.done ? ' (done)' : ''}</option>)}
            </optgroup>
          ))}
        </select>
        <span className="hint">Choosing a project files the task under that project&apos;s client.</span>
      </div>
      <label className="check">
        <input type="checkbox" name="showToClient" defaultChecked={task?.show_to_client ?? true} />
        When done, show it in the client&apos;s work log (client tasks only)
      </label>
    </>
  );
}
