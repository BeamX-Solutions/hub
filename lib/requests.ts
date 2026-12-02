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
  /** Team side only: when the oldest client message the team hasn't answered was sent (null if none, or closed). */
  waiting_since: Date | null;
  /** Team side only: whether anyone at BeamX has replied publicly yet. */
  team_replied: boolean;
};

export type Comment = {
  id: number;
  request_id: number;
  author_id: number | null;
  author_name: string | null;
  author_kind: 'staff' | 'client' | null;
  body: string;
  internal: boolean;
  /** Sent as an email reply rather than typed in Hub. */
  via_email: boolean;
  created_at: Date;
};

/**
 * Client users see the number of non-internal comments only. The team also gets reply tracking: a request is
 * waiting on the team from the first client message (the request itself, or a client reply) that has no public
 * team reply after it. Internal notes and status changes don't count as replies. Requests that are closed or
 * awaiting the client are never waiting.
 */
const select = (sql: ReturnType<typeof db>, includeInternal: boolean) => sql`
  select r.*, c.name as client_name, p.name as project_name, u.name as creator_name, u.kind as creator_kind,
    (select count(*)::int from request_comments rc where rc.request_id = r.id ${includeInternal ? sql`` : sql`and not rc.internal`}) as comment_count
    ${includeInternal ? sql`, rt.team_replied, rt.waiting_since` : sql`, false as team_replied, null::timestamptz as waiting_since`}
  from requests r
  join clients c on c.id = r.client_id
  left join projects p on p.id = r.project_id
  left join users u on u.id = r.created_by
  ${includeInternal ? sql`cross join lateral (${replyTracking(sql)}) rt` : sql``}`;

/** team_replied and waiting_since for request r (see select). */
const replyTracking = (sql: ReturnType<typeof db>) => sql`
  select ls.at is not null as team_replied,
    case when r.status in ('new', 'accepted', 'in_progress') then (
      select min(m.at) from (
        select r.created_at as at where u.kind = 'client'
        union all
        select rc.created_at from request_comments rc join users cu on cu.id = rc.author_id
        where rc.request_id = r.id and not rc.internal and cu.kind = 'client'
      ) m where ls.at is null or m.at > ls.at
    ) end as waiting_since
  from (select max(rc.created_at) as at from request_comments rc join users su on su.id = rc.author_id
        where rc.request_id = r.id and not rc.internal and su.kind = 'staff') ls`;

/** Open requests where a client message has had no reply, oldest wait first. */
export async function listWaitingRequests(): Promise<Request[]> {
  const sql = db();
  return sql<Request[]>`select * from (${select(sql, true)}) x where x.waiting_since is not null order by x.waiting_since limit 300`;
}

/** Hours until the first public team reply, for requests clients opened in the last `days` days. */
export async function firstReplyStats(days = 30): Promise<{ answered: number; avgHours: number | null; unanswered: number }> {
  const [row] = await db()`
    select count(f.at)::int as answered, count(*)::int - count(f.at)::int as unanswered,
      avg(extract(epoch from f.at - r.created_at) / 3600)::float as avg_hours
    from requests r join users u on u.id = r.created_by and u.kind = 'client'
    cross join lateral (select min(rc.created_at) as at from request_comments rc join users su on su.id = rc.author_id
                        where rc.request_id = r.id and not rc.internal and su.kind = 'staff') f
    where r.created_at > now() - make_interval(days => ${days})`;
  return { answered: row.answered, unanswered: row.unanswered, avgHours: row.avg_hours };
}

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

export async function addComment(c: { requestId: number; authorId: number; body: string; internal: boolean; viaEmail?: boolean }): Promise<number> {
  const sql = db();
  const [row] = await sql`insert into request_comments (request_id, author_id, body, internal, via_email)
            values (${c.requestId}, ${c.authorId}, ${c.body}, ${c.internal}, ${c.viaEmail ?? false}) returning id`;
  await sql`update requests set updated_at = now() where id = ${c.requestId}`;
  return row.id;
}

export async function requestCounts(): Promise<Record<RequestStatus, number>> {
  const rows = await db()`select status, count(*)::int as n from requests group by status`;
  const out = { new: 0, accepted: 0, in_progress: 0, awaiting_client: 0, done: 0, declined: 0 } as Record<RequestStatus, number>;
  for (const r of rows) out[r.status as RequestStatus] = r.n;
  return out;
}
