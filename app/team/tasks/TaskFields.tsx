import { PRIORITIES, TASK_STATUSES, priorityLabel, taskStatusLabel } from '@/lib/labels';
import { dayISO } from '@/lib/format';
import type { Task } from '@/lib/tasks';

type Option = { id: number; name: string };

/** The fields shared by the new-task and edit-task forms. */
export function TaskFields({ task, staff, clients, requests, defaults = {} }: {
  task?: Task;
  staff: Option[];
  clients: Option[];
  requests: { id: number; title: string; client_name: string }[];
  defaults?: { clientId?: number; assigneeId?: number; status?: string };
}) {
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
      <div className="fields3">
        <div className="field">
          <label htmlFor="assigneeId">Assigned to</label>
          <select id="assigneeId" name="assigneeId" defaultValue={task?.assignee_id ?? defaults.assigneeId ?? ''}>
            <option value="">Nobody yet</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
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
      <label className="check">
        <input type="checkbox" name="showToClient" defaultChecked={task?.show_to_client ?? true} />
        When done, show it in the client&apos;s work log (client tasks only)
      </label>
    </>
  );
}
