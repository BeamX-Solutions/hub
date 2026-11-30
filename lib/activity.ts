import 'server-only';
import { db } from './db';

export type Activity = {
  id: number;
  client_id: number | null;
  client_name: string | null;
  actor_name: string | null;
  actor_kind: 'staff' | 'client' | null;
  kind: string;
  summary: string;
  request_id: number | null;
  task_id: number | null;
  client_visible: boolean;
  created_at: Date;
};

export async function logActivity(a: {
  clientId: number | null;
  actorId: number | null;
  kind: string;
  summary: string;
  requestId?: number | null;
  taskId?: number | null;
  clientVisible?: boolean;
}) {
  await db()`insert into activity (client_id, actor_id, kind, summary, request_id, task_id, client_visible)
             values (${a.clientId}, ${a.actorId}, ${a.kind}, ${a.summary}, ${a.requestId ?? null}, ${a.taskId ?? null}, ${a.clientVisible ?? false})`;
}

const select = (sql: ReturnType<typeof db>) => sql`
  select a.*, c.name as client_name, u.name as actor_name, u.kind as actor_kind
  from activity a
  left join clients c on c.id = a.client_id
  left join users u on u.id = a.actor_id`;

/** A client's timeline. Clients only ever get the client_visible entries. */
export async function clientActivity(clientId: number, opts: { visibleOnly: boolean; limit?: number }): Promise<Activity[]> {
  const sql = db();
  return sql<Activity[]>`${select(sql)}
    where a.client_id = ${clientId} ${opts.visibleOnly ? sql`and a.client_visible` : sql``}
    order by a.created_at desc limit ${opts.limit ?? 100}`;
}

export async function recentActivity(limit = 30): Promise<Activity[]> {
  const sql = db();
  return sql<Activity[]>`${select(sql)} order by a.created_at desc limit ${limit}`;
}
