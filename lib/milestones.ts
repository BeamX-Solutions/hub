import 'server-only';
import { logActivity } from './activity';
import { getProject, type Project } from './clients';
import { db } from './db';
import { sendMail } from './email';
import { fmtDayYear } from './format';
import { clientEmails } from './notify';

// Project plans: each project has an ordered list of milestones, and tasks can sit under one. Not server actions:
// callers check the session first. A milestone is done only when someone marks it; "in progress" comes from its tasks.

export type Milestone = {
  id: number;
  project_id: number;
  position: number;
  name: string;
  description: string;
  due_on: Date | null;
  show_to_client: boolean;
  completed_at: Date | null;
  completed_by: number | null;
  completer_name: string | null;
  created_at: Date;
  /** Tasks under it, and how many of them are done. */
  tasks_total: number;
  tasks_done: number;
  /** Whether any of its tasks has been started (in progress, review or done). */
  started: boolean;
};

export type MilestoneState = 'done' | 'in_progress' | 'not_started';

export const milestoneState = (m: Pick<Milestone, 'completed_at' | 'started'>): MilestoneState =>
  m.completed_at ? 'done' : m.started ? 'in_progress' : 'not_started';

export const milestoneStateLabel: Record<MilestoneState, string> = { done: 'Done', in_progress: 'In progress', not_started: 'Not started' };

/** All its tasks are done but nobody has marked the milestone done yet: the page asks whether to. */
export const readyToClose = (m: Milestone) => !m.completed_at && m.tasks_total > 0 && m.tasks_done === m.tasks_total;

const select = (sql: ReturnType<typeof db>) => sql`
  select m.*, u.name as completer_name,
    (select count(*)::int from tasks t where t.milestone_id = m.id) as tasks_total,
    (select count(*)::int from tasks t where t.milestone_id = m.id and t.status = 'done') as tasks_done,
    exists (select 1 from tasks t where t.milestone_id = m.id and t.status in ('in_progress', 'review', 'done')) as started
  from milestones m left join users u on u.id = m.completed_by`;

export async function listMilestones(projectId: number): Promise<Milestone[]> {
  const sql = db();
  return sql<Milestone[]>`${select(sql)} where m.project_id = ${projectId} order by m.position, m.id`;
}

export async function getMilestone(id: number): Promise<Milestone | null> {
  const sql = db();
  const [row] = await sql<Milestone[]>`${select(sql)} where m.id = ${id}`;
  return row ?? null;
}

export type MilestoneFields = { name: string; description: string; dueOn: string | null; showToClient: boolean };

/** Adds a milestone at the end of the plan. */
export async function createMilestone(projectId: number, f: MilestoneFields): Promise<number> {
  const [row] = await db()`
    insert into milestones (project_id, position, name, description, due_on, show_to_client)
    values (${projectId}, (select coalesce(max(position), 0) + 1 from milestones where project_id = ${projectId}),
            ${f.name}, ${f.description}, ${f.dueOn}, ${f.showToClient})
    returning id`;
  return row.id as number;
}

export async function updateMilestone(id: number, f: MilestoneFields) {
  await db()`update milestones set name = ${f.name}, description = ${f.description}, due_on = ${f.dueOn}, show_to_client = ${f.showToClient} where id = ${id}`;
}

/** Swaps a milestone with the one before or after it. Positions are renumbered 1, 2, 3... first, so gaps don't matter. */
export async function moveMilestone(id: number, dir: 'up' | 'down') {
  await db().begin(async (sql) => {
    const [m] = await sql`select project_id from milestones where id = ${id} for update`;
    if (!m) return;
    const ids = (await sql`select id from milestones where project_id = ${m.project_id} order by position, id for update`).map((r) => r.id as number);
    const i = ids.indexOf(id), j = dir === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    for (const [pos, mid] of ids.entries()) await sql`update milestones set position = ${pos + 1} where id = ${mid}`;
  });
}

/** Marks a milestone done (or not). Returns false when nothing changed. */
export async function setMilestoneDone(id: number, done: boolean, byUserId: number): Promise<boolean> {
  const rows = await db()`
    update milestones set completed_at = ${done ? new Date() : null}, completed_by = ${done ? byUserId : null}
    where id = ${id} and (completed_at is null) = ${done}
    returning id`;
  return rows.length > 0;
}

/** Deletes a milestone. Its tasks stay on the project, outside any milestone. */
export async function deleteMilestone(id: number) {
  await db()`delete from milestones where id = ${id}`;
}

/** How far along each project's plan is, for the client page: milestones done and in total. */
export async function planProgress(clientId: number): Promise<Map<number, { done: number; total: number }>> {
  const rows = await db()<{ project_id: number; done: number; total: number }[]>`
    select m.project_id, count(*)::int as total, count(m.completed_at)::int as done
    from milestones m join projects p on p.id = m.project_id
    where p.client_id = ${clientId}
    group by m.project_id`;
  return new Map(rows.map((r) => [r.project_id, { done: r.done, total: r.total }]));
}

export type PlanOption = {
  /** client_id and client_name are null for BeamX's own projects. */
  project_id: number; project_name: string; client_id: number | null; client_name: string | null;
  milestones: { id: number; name: string; done: boolean }[];
};

/**
 * Active projects of active clients (BeamX's own first) with their milestones, for the task form's "Project" picker.
 * A project the task already belongs to is kept even if it or its client has since been archived.
 */
export async function planOptions(keepProjectId: number | null = null): Promise<PlanOption[]> {
  const rows = await db()<{ project_id: number; project_name: string; client_id: number | null; client_name: string | null; m_id: number | null; m_name: string | null; m_done: boolean | null }[]>`
    select p.id as project_id, p.name as project_name, c.id as client_id, c.name as client_name,
           m.id as m_id, m.name as m_name, m.completed_at is not null as m_done
    from projects p left join clients c on c.id = p.client_id
    left join milestones m on m.project_id = p.id
    where (p.status = 'active' and (c.id is null or c.status <> 'archived')) or p.id = ${keepProjectId}
    order by (c.id is not null), lower(c.name), lower(p.name), p.id, m.position, m.id`;
  const out: PlanOption[] = [];
  for (const r of rows) {
    let p = out.at(-1);
    if (!p || p.project_id !== r.project_id) {
      p = { project_id: r.project_id, project_name: r.project_name, client_id: r.client_id, client_name: r.client_name, milestones: [] };
      out.push(p);
    }
    if (r.m_id) p.milestones.push({ id: r.m_id, name: r.m_name ?? '', done: !!r.m_done });
  }
  return out;
}

export type DueMilestone = { id: number; name: string; due_on: Date; project_id: number; project_name: string; client_name: string | null; tasks_total: number; tasks_done: number };

/** Open milestones due within `days` days, overdue ones included, on active projects of clients still on the books. */
export async function milestonesDue(days = 14): Promise<DueMilestone[]> {
  return db()<DueMilestone[]>`
    select m.id, m.name, m.due_on, p.id as project_id, p.name as project_name, c.name as client_name,
      (select count(*)::int from tasks t where t.milestone_id = m.id) as tasks_total,
      (select count(*)::int from tasks t where t.milestone_id = m.id and t.status = 'done') as tasks_done
    from milestones m join projects p on p.id = m.project_id left join clients c on c.id = p.client_id
    where m.completed_at is null and m.due_on is not null
      and m.due_on <= (now() at time zone 'Africa/Lagos')::date + ${days}::int
      and p.status = 'active' and (c.id is null or c.status <> 'archived')
    order by m.due_on, lower(c.name), m.position`;
}

// ---- The client's view (portal) ----

export type ClientPlan = {
  project_id: number;
  project_name: string;
  milestones: { id: number; name: string; description: string; due_on: Date | null; completed_at: Date | null; started: boolean }[];
};

/**
 * The plans a client sees in the portal: their active projects' milestones that are shown to the client, in order.
 * Scoped to the client in the SQL. Names, descriptions, dates and state only: never tasks, people or notes.
 */
export async function clientPlans(clientId: number): Promise<ClientPlan[]> {
  const rows = await db()<(ClientPlan['milestones'][number] & { project_id: number; project_name: string })[]>`
    select p.id as project_id, p.name as project_name, m.id, m.name, m.description, m.due_on, m.completed_at,
      exists (select 1 from tasks t where t.milestone_id = m.id and t.status in ('in_progress', 'review', 'done')) as started
    from milestones m join projects p on p.id = m.project_id
    where p.client_id = ${clientId} and p.status = 'active' and m.show_to_client
    order by lower(p.name), p.id, m.position, m.id`;
  const out: ClientPlan[] = [];
  for (const { project_id, project_name, ...m } of rows) {
    let p = out.at(-1);
    if (!p || p.project_id !== project_id) out.push(p = { project_id, project_name, milestones: [] });
    p.milestones.push(m);
  }
  return out;
}

// ---- Shared by the task form, the project page and weekly-report suggestions ----

/**
 * Reads a "Project" picker value: "p:<project id>" for a project alone, "m:<milestone id>" for one of its milestones,
 * "" for none. Returns the project, milestone and the project's client (null for BeamX's own), null for none, or an
 * error message.
 */
export async function resolvePlan(value: string): Promise<{ projectId: number; milestoneId: number | null; clientId: number | null } | null | string> {
  const plan = value.match(/^([pm]):(\d+)$/);
  if (!plan) return null;
  let projectId = Number(plan[2]), milestoneId: number | null = null;
  if (plan[1] === 'm') {
    const m = await getMilestone(projectId);
    if (!m) return 'That milestone no longer exists.';
    milestoneId = m.id; projectId = m.project_id;
  }
  const p = await getProject(projectId);
  if (!p) return 'That project no longer exists.';
  return { projectId, milestoneId, clientId: p.client_id };
}

/**
 * Marks a milestone done (or reopens it) and records it: a milestone the client can see goes in their work log when
 * finished, and with `notify` their portal users are emailed with what's next. Everything else is team-only activity.
 * Returns null when nothing changed, else whether the client sees it and who was emailed (null if nobody was asked).
 */
export async function markMilestone(m: Milestone, project: Project, done: boolean, actorId: number, notify = false) {
  if (!(await setMilestoneDone(m.id, done, actorId))) return null;
  const forClient = done && m.show_to_client && project.client_id !== null; // BeamX's own projects have no client
  await logActivity({
    clientId: project.client_id, actorId, kind: done ? 'milestone_done' : 'milestone_reopened',
    summary: done ? `${project.name}: ${m.name} finished` : `${project.name}: ${m.name} reopened`,
    clientVisible: forClient,
  });
  let emailed: string[] | null = null;
  if (forClient && notify && project.client_id) {
    emailed = await clientEmails(project.client_id);
    const next = (await listMilestones(project.id)).find((x) => x.show_to_client && !x.completed_at);
    await sendMail({
      to: emailed,
      subject: `[BeamX Hub] ${project.name}: ${m.name} is done`,
      heading: `${m.name} is done`,
      lines: [
        `We've finished ${m.name} on ${project.name}.`,
        next ? `Next up: ${next.name}${next.due_on ? `, which we're aiming to finish by ${fmtDayYear(next.due_on)}` : ''}.` : 'That was the last step in the plan.',
      ],
      action: { label: 'See the plan', path: '/portal/projects' },
    });
  }
  return { forClient, emailed };
}
