import 'server-only';
import { db } from './db';
import type { Priority, TaskStatus } from './labels';

export type Task = {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assignee_id: number | null;
  assignee_name: string | null;
  client_id: number | null;
  client_name: string | null;
  request_id: number | null;
  request_title: string | null;
  due_on: Date | null;
  show_to_client: boolean;
  created_by: number | null;
  creator_name: string | null;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
  completer_name: string | null;
  schedule_id: number | null;
};

const select = (sql: ReturnType<typeof db>) => sql`
  select t.*, a.name as assignee_name, c.name as client_name, r.title as request_title,
         cr.name as creator_name, cp.name as completer_name
  from tasks t
  left join users a on a.id = t.assignee_id
  left join clients c on c.id = t.client_id
  left join requests r on r.id = t.request_id
  left join users cr on cr.id = t.created_by
  left join users cp on cp.id = t.completed_by`;

const order = (sql: ReturnType<typeof db>) => sql`
  order by (t.due_on is null), t.due_on,
           case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
           t.created_at`;

export type TaskFilter = {
  assigneeId?: number | 'none';
  clientId?: number | 'internal';
  /** How many days of finished tasks to include (default 14). */
  doneDays?: number;
};

export async function listTasks(f: TaskFilter = {}): Promise<Task[]> {
  const sql = db();
  return sql<Task[]>`${select(sql)}
    where (t.status <> 'done' or t.completed_at > now() - make_interval(days => ${f.doneDays ?? 14}))
      ${f.assigneeId === 'none' ? sql`and t.assignee_id is null` : f.assigneeId ? sql`and t.assignee_id = ${f.assigneeId}` : sql``}
      ${f.clientId === 'internal' ? sql`and t.client_id is null` : f.clientId ? sql`and t.client_id = ${f.clientId}` : sql``}
    ${order(sql)}
    limit 500`;
}

export async function tasksForRequest(requestId: number): Promise<Task[]> {
  const sql = db();
  return sql<Task[]>`${select(sql)} where t.request_id = ${requestId} ${order(sql)}`;
}

export async function getTask(id: number): Promise<Task | null> {
  const sql = db();
  const [row] = await sql<Task[]>`${select(sql)} where t.id = ${id}`;
  return row ?? null;
}

export type TaskFields = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assigneeId: number | null;
  clientId: number | null;
  requestId: number | null;
  dueOn: string | null;
  showToClient: boolean;
};

export async function createTask(t: TaskFields & { createdBy: number }): Promise<number> {
  const done = t.status === 'done';
  const [row] = await db()`
    insert into tasks (title, description, status, priority, assignee_id, client_id, request_id, due_on, show_to_client,
                       created_by, completed_at, completed_by)
    values (${t.title}, ${t.description}, ${t.status}, ${t.priority}, ${t.assigneeId}, ${t.clientId}, ${t.requestId},
            ${t.dueOn}, ${t.showToClient}, ${t.createdBy}, ${done ? new Date() : null}, ${done ? t.createdBy : null})
    returning id`;
  return row.id;
}

/** Returns true if this edit has just finished the task. */
export async function updateTask(id: number, t: TaskFields, byUserId: number): Promise<boolean> {
  const sql = db();
  await sql`
    update tasks set title = ${t.title}, description = ${t.description}, priority = ${t.priority},
      assignee_id = ${t.assigneeId}, client_id = ${t.clientId}, request_id = ${t.requestId}, due_on = ${t.dueOn},
      show_to_client = ${t.showToClient}, updated_at = now()
    where id = ${id}`;
  return setTaskStatus(id, t.status, byUserId);
}

/** Changes the status and keeps completed_at / completed_by right. Returns true if the task has just been finished. */
export async function setTaskStatus(id: number, status: TaskStatus, byUserId: number): Promise<boolean> {
  const sql = db();
  const [before] = await sql`select status from tasks where id = ${id}`;
  if (!before || before.status === status) return false;
  await sql`
    update tasks set status = ${status}, updated_at = now(),
      completed_at = ${status === 'done' ? new Date() : null},
      completed_by = ${status === 'done' ? byUserId : null}
    where id = ${id}`;
  return status === 'done';
}

export async function deleteTask(id: number) {
  await db()`delete from tasks where id = ${id}`;
}
