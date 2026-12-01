import 'server-only';
import { db } from './db';
import type { Priority, RequestStatus } from './labels';

export type Request = {
  id: number;
  client_id: number;
  client_name: string;
  project_id: number | null;
  project_name: string | null;
  title: string;
  body: string;
  status: RequestStatus;
  priority: Priority;
  created_by: number | null;
  creator_name: string | null;
  creator_kind: 'staff' | 'client' | null;
  created_at: Date;
  updated_at: Date;
  closed_at: Date | null;
  comment_count: number;
};

export type Comment = {
  id: number;
  request_id: number;
  author_id: number | null;
  author_name: string | null;
  author_kind: 'staff' | 'client' | null;
  body: string;
  internal: boolean;
  created_at: Date;
};

/** Client users see the number of non-internal comments only. */
const select = (sql: ReturnType<typeof db>, includeInternal: boolean) => sql`
  select r.*, c.name as client_name, p.name as project_name, u.name as creator_name, u.kind as creator_kind,
    (select count(*)::int from request_comments rc where rc.request_id = r.id ${includeInternal ? sql`` : sql`and not rc.internal`}) as comment_count
  from requests r
  join clients c on c.id = r.client_id
  left join projects p on p.id = r.project_id
  left join users u on u.id = r.created_by`;

export async function listRequestsForTeam(f: { statuses?: RequestStatus[]; clientId?: number }): Promise<Request[]> {
  const sql = db();
  return sql<Request[]>`${select(sql, true)}
    where true
      ${f.statuses?.length ? sql`and r.status in ${sql(f.statuses)}` : sql``}
      ${f.clientId ? sql`and r.client_id = ${f.clientId}` : sql``}
    order by case r.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
             r.updated_at desc
    limit 300`;
}

export async function listRequestsForClient(clientId: number, statuses?: RequestStatus[]): Promise<Request[]> {
  const sql = db();
  return sql<Request[]>`${select(sql, false)}
    where r.client_id = ${clientId} ${statuses?.length ? sql`and r.status in ${sql(statuses)}` : sql``}
    order by r.updated_at desc limit 300`;
}

export async function getRequest(id: number): Promise<Request | null> {
  const sql = db();
  const [row] = await sql<Request[]>`${select(sql, true)} where r.id = ${id}`;
  return row ?? null;
}

/** The request only if it belongs to this client. Every client-side lookup must go through this. */
export async function getRequestForClient(id: number, clientId: number): Promise<Request | null> {
  const sql = db();
  const [row] = await sql<Request[]>`${select(sql, false)} where r.id = ${id} and r.client_id = ${clientId}`;
  return row ?? null;
}

export async function createRequest(r: {
  clientId: number; projectId: number | null; title: string; body: string; priority: Priority; createdBy: number;
}): Promise<number> {
  const [row] = await db()`
    insert into requests (client_id, project_id, title, body, priority, created_by)
    values (${r.clientId}, ${r.projectId}, ${r.title}, ${r.body}, ${r.priority}, ${r.createdBy})
    returning id`;
  return row.id;
}

export async function setRequestStatus(id: number, status: RequestStatus) {
  const closed = status === 'done' || status === 'declined';
  await db()`update requests set status = ${status}, updated_at = now(),
               closed_at = ${closed ? db()`coalesce(closed_at, now())` : null}
             where id = ${id}`;
}

export async function updateRequestDetails(id: number, d: { priority: Priority; projectId: number | null }) {
  await db()`update requests set priority = ${d.priority}, project_id = ${d.projectId}, updated_at = now() where id = ${id}`;
}

export async function listComments(requestId: number, includeInternal: boolean): Promise<Comment[]> {
  const sql = db();
  return sql<Comment[]>`
    select rc.*, u.name as author_name, u.kind as author_kind
    from request_comments rc left join users u on u.id = rc.author_id
    where rc.request_id = ${requestId} ${includeInternal ? sql`` : sql`and not rc.internal`}
    order by rc.created_at`;
}

export async function addComment(c: { requestId: number; authorId: number; body: string; internal: boolean }): Promise<number> {
  const sql = db();
  const [row] = await sql`insert into request_comments (request_id, author_id, body, internal)
            values (${c.requestId}, ${c.authorId}, ${c.body}, ${c.internal}) returning id`;
  await sql`update requests set updated_at = now() where id = ${c.requestId}`;
  return row.id;
}

export async function requestCounts(): Promise<Record<RequestStatus, number>> {
  const rows = await db()`select status, count(*)::int as n from requests group by status`;
  const out = { new: 0, accepted: 0, in_progress: 0, awaiting_client: 0, done: 0, declined: 0 } as Record<RequestStatus, number>;
  for (const r of rows) out[r.status as RequestStatus] = r.n;
  return out;
}
