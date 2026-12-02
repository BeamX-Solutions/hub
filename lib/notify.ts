import 'server-only';
import { db } from './db';
import { logActivity } from './activity';

/** Everyone on the team who should hear about client activity: active staff who have set a password, plus TEAM_ALERT_EMAILS. */
export async function staffEmails(exceptUserId?: number): Promise<string[]> {
  const rows = await db()`select id, email from users where kind = 'staff' and active and password_hash is not null`;
  const extra = (process.env.TEAM_ALERT_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return [...new Set([...rows.filter((r) => r.id !== exceptUserId).map((r) => r.email as string), ...extra])];
}

/** Active users at a client who have set a password. */
export async function clientEmails(clientId: number, exceptUserId?: number): Promise<string[]> {
  const rows = await db()`select id, email from users where client_id = ${clientId} and active and password_hash is not null`;
  return rows.filter((r) => r.id !== exceptUserId).map((r) => r.email as string);
}

/** Active users at a client who have set a password, with their ids (for personal reply addresses). */
export async function clientRecipients(clientId: number): Promise<{ id: number; email: string }[]> {
  return db()<{ id: number; email: string }[]>`select id, email from users where client_id = ${clientId} and active and password_hash is not null order by id`;
}

export async function userEmail(id: number | null): Promise<string | null> {
  if (!id) return null;
  const [row] = await db()`select email from users where id = ${id} and active and password_hash is not null`;
  return row?.email ?? null;
}

/** Records a finished task in the activity log; client tasks marked "show to client" land in the client's work log. */
export async function recordTaskDone(t: { id: number; title: string; client_id: number | null; request_id: number | null; show_to_client: boolean }, actorId: number) {
  await logActivity({
    clientId: t.client_id,
    actorId,
    kind: 'task_done',
    summary: `Completed: ${t.title}`,
    taskId: t.id,
    requestId: t.request_id,
    clientVisible: !!t.client_id && t.show_to_client,
  });
}
