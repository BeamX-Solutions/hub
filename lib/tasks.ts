import 'server-only';
import { db } from './db';
import type { Priority, TaskStatus } from './labels';

export type Task = {
  id: number;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  /** The first assignee (kept in step with assignee_ids[0]). */
  assignee_id: number | null;
  /** Everyone assigned, first assignee first. */
  assignee_ids: number[];
  /** Their names, joined with commas, or null when nobody is assigned. */
  assignee_name: string | null;
  assignee_names: string[];
  client_id: number | null;
  client_name: string | null;
  request_id: number | null;
  request_title: string | null;
  project_id: number | null;
  project_name: string | null;
  milestone_id: number | null;
  milestone_name: string | null;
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
  select t.*, coalesce(a.ids, '{}') as assignee_ids, coalesce(a.names, '{}') as assignee_names,
         array_to_string(a.names, ', ') as assignee_name, c.name as client_name, r.title as request_title,
         p.name as project_name, m.name as milestone_name,
         cr.name as creator_name, cp.name as completer_name
  from tasks t
  left join lateral (
    select array_agg(u.id order by u.id <> t.assignee_id, u.name) as ids,
           array_agg(u.name order by u.id <> t.assignee_id, u.name) as names
    from task_assignees ta join users u on u.id = ta.user_id where ta.task_id = t.id
  ) a on true
  left join clients c on c.id = t.client_id
  left join requests r on r.id = t.request_id
  left join projects p on p.id = t.project_id
  left join milestones m on m.id = t.milestone_id
  left join users cr on cr.id = t.created_by
  left join users cp on cp.id = t.completed_by`;

const order = (sql: ReturnType<typeof db>) => sql`
  order by (t.due_on is null), t.due_on,
           case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
           t.created_at`;

export type TaskFilter = {
  assigneeId?: number | 'none';
  clientId?: number | 'internal';
  projectId?: number;
  /** How many days of finished tasks to include (default 14). */
  doneDays?: number;
};

export async function listTasks(f: TaskFilter = {}): Promise<Task[]> {
  const sql = db();
  return sql<Task[]>`${select(sql)}
    where (t.status <> 'done' or t.completed_at > now() - make_interval(days => ${f.doneDays ?? 14}))
      ${f.assigneeId === 'none' ? sql`and not exists (select 1 from task_assignees ta where ta.task_id = t.id)`
        : f.assigneeId ? sql`and exists (select 1 from task_assignees ta where ta.task_id = t.id and ta.user_id = ${f.assigneeId})` : sql``}
      ${f.clientId === 'internal' ? sql`and t.client_id is null` : f.clientId ? sql`and t.client_id = ${f.clientId}` : sql``}
      ${f.projectId ? sql`and t.project_id = ${f.projectId}` : sql``}
    ${order(sql)}
    limit 500`;
}

export async function tasksForRequest(requestId: number): Promise<Task[]> {
  const sql = db();
  return sql<Task[]>`${select(sql)} where t.request_id = ${requestId} ${order(sql)}`;
}

/** Every task on a project, finished ones included, for its plan. */
export async function tasksForProject(projectId: number): Promise<Task[]> {
  const sql = db();
  return sql<Task[]>`${select(sql)} where t.project_id = ${projectId} ${order(sql)}`;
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
  /** Everyone assigned, first assignee first. */
  assigneeIds: number[];
  clientId: number | null;
  requestId: number | null;
  /** The project and milestone it belongs to; the milestone is always one of that project's. */
  projectId: number | null;
  milestoneId: number | null;
  dueOn: string | null;
  showToClient: boolean;
};

type Sql = ReturnType<typeof db>;

/** Replaces a task's assignees and keeps tasks.assignee_id pointing at the first of them. */
export async function setAssignees(sql: Sql, taskId: number, userIds: number[]) {
  const ids = [...new Set(userIds)];
  await sql`delete from task_assignees where task_id = ${taskId} ${ids.length ? sql`and user_id <> all(${ids}::int[])` : sql``}`;
  for (const u of ids) await sql`insert into task_assignees (task_id, user_id) values (${taskId}, ${u}) on conflict do nothing`;
  await sql`update tasks set assignee_id = ${ids[0] ?? null} where id = ${taskId}`;
}

export async function createTask(t: TaskFields & { createdBy: number }): Promise<number> {
  const done = t.status === 'done';
  return db().begin(async (tx) => {
    const sql = tx as unknown as Sql;
    const [row] = await sql`
      insert into tasks (title, description, status, priority, client_id, request_id, project_id, milestone_id, due_on,
                         show_to_client, created_by, completed_at, completed_by)
      values (${t.title}, ${t.description}, ${t.status}, ${t.priority}, ${t.clientId}, ${t.requestId},
              ${t.projectId}, ${t.milestoneId}, ${t.dueOn}, ${t.showToClient}, ${t.createdBy}, ${done ? new Date() : null}, ${done ? t.createdBy : null})
      returning id`;
    await setAssignees(sql, row.id, t.assigneeIds);
    return row.id as number;
  });
}

/** Returns true if this edit has just finished the task. */
export async function updateTask(id: number, t: TaskFields, byUserId: number): Promise<boolean> {
  await db().begin(async (tx) => {
    const sql = tx as unknown as Sql;
    await sql`
      update tasks set title = ${t.title}, description = ${t.description}, priority = ${t.priority},
        client_id = ${t.clientId}, request_id = ${t.requestId}, project_id = ${t.projectId},
        milestone_id = ${t.milestoneId}, due_on = ${t.dueOn},
        show_to_client = ${t.showToClient}, updated_at = now()
      where id = ${id}`;
    await setAssignees(sql, id, t.assigneeIds);
  });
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
