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
  detail: string | null;
  request_id: number | null;
  request_title: string | null;
  task_id: number | null;
  client_visible: boolean;
  created_at: Date;
};

export async function logActivity(a: {
  clientId: number | null;
  actorId: number | null;
  kind: string;
  summary: string;
  detail?: string | null;
  requestId?: number | null;
  taskId?: number | null;
  clientVisible?: boolean;
}) {
  await db()`insert into activity (client_id, actor_id, kind, summary, detail, request_id, task_id, client_visible)
             values (${a.clientId}, ${a.actorId}, ${a.kind}, ${a.summary}, ${a.detail ?? null}, ${a.requestId ?? null}, ${a.taskId ?? null}, ${a.clientVisible ?? false})`;
}

const select = (sql: ReturnType<typeof db>) => sql`
  select a.*, c.name as client_name, u.name as actor_name, u.kind as actor_kind, rq.title as request_title
  from activity a
  left join clients c on c.id = a.client_id
  left join users u on u.id = a.actor_id
  left join requests rq on rq.id = a.request_id`;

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

/** A request's client-visible history (opened, status changes), newest first. Scoped to the client in the query. */
export async function requestHistory(requestId: number, clientId: number): Promise<Activity[]> {
  const sql = db();
  return sql<Activity[]>`${select(sql)}
    where a.request_id = ${requestId} and a.client_id = ${clientId} and a.client_visible
      and a.kind in ('request_created', 'request_status')
    order by a.created_at desc, a.id desc limit 30`;
}

/**
 * What an edit changed, for the team's activity log: the names of the fields that changed, and a line per field with
 * the old and new value. Long fields (notes) are named without their text.
 */
export function describeChanges(
  before: Record<string, unknown>, after: Record<string, unknown>, labels: Record<string, string>, nameOnly: string[] = [],
): { fields: string[]; detail: string } {
  const show = (x: unknown) => (x == null || x === '' ? '(blank)' : String(x).length > 80 ? `${String(x).slice(0, 80)}…` : String(x));
  const fields: string[] = [], lines: string[] = [];
  for (const [key, label] of Object.entries(labels)) {
    const a = before[key] ?? null, b = after[key] ?? null;
    if ((a === '' ? null : a) === (b === '' ? null : b)) continue;
    fields.push(label.toLowerCase());
    lines.push(nameOnly.includes(key) ? `${label} edited` : `${label}: ${show(a)} → ${show(b)}`);
  }
  return { fields, detail: lines.join('\n') };
}
