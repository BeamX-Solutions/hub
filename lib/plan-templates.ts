import 'server-only';
import { db } from './db';

// Plan templates: a project's milestones (and the titles of their tasks) saved to start other projects from.
// Not server actions: callers check the session first.

export type TemplateSummary = { id: number; name: string; milestones: number; tasks: number; updated_at: Date; creator_name: string | null };

export type Template = {
  id: number;
  name: string;
  milestones: { id: number; name: string; description: string; offset_days: number | null; show_to_client: boolean; tasks: string[] }[];
};

export async function listTemplates(): Promise<TemplateSummary[]> {
  return db()<TemplateSummary[]>`
    select t.id, t.name, t.updated_at, u.name as creator_name,
      (select count(*)::int from plan_template_milestones m where m.template_id = t.id) as milestones,
      (select count(*)::int from plan_template_tasks k join plan_template_milestones m on m.id = k.template_milestone_id where m.template_id = t.id) as tasks
    from plan_templates t left join users u on u.id = t.created_by
    order by lower(t.name), t.id`;
}

export async function getTemplate(id: number): Promise<Template | null> {
  const sql = db();
  const [t] = await sql<{ id: number; name: string }[]>`select id, name from plan_templates where id = ${id}`;
  if (!t) return null;
  const ms = await sql<{ id: number; name: string; description: string; offset_days: number | null; show_to_client: boolean }[]>`
    select id, name, description, offset_days, show_to_client from plan_template_milestones where template_id = ${id} order by position, id`;
  const tasks = await sql<{ template_milestone_id: number; title: string }[]>`
    select k.template_milestone_id, k.title from plan_template_tasks k join plan_template_milestones m on m.id = k.template_milestone_id
    where m.template_id = ${id} order by k.position, k.id`;
  return { ...t, milestones: ms.map((m) => ({ ...m, tasks: tasks.filter((k) => k.template_milestone_id === m.id).map((k) => k.title) })) };
}

/**
 * Saves a project's plan as a new template, or over an existing one (`replaceId`). Target dates become days after the
 * day the plan was first made (its earliest milestone), so a template keeps the plan's pacing. Tasks keep only their
 * titles. Returns the template's id, or null if the template to replace no longer exists.
 */
export async function saveTemplate(projectId: number, name: string, byUserId: number, replaceId: number | null = null): Promise<number | null> {
  return db().begin(async (sql) => {
    let id = replaceId;
    if (id) {
      const rows = await sql`update plan_templates set name = ${name}, updated_at = now() where id = ${id} returning id`;
      if (!rows.length) return null;
      await sql`delete from plan_template_milestones where template_id = ${id}`;
    } else {
      [{ id }] = await sql`insert into plan_templates (name, created_by) values (${name}, ${byUserId}) returning id`;
    }
    const [{ base }] = await sql`select min((created_at at time zone 'Africa/Lagos')::date) as base from milestones where project_id = ${projectId}`;
    const ms = await sql<{ id: number; name: string; description: string; offset_days: number | null; show_to_client: boolean }[]>`
      select id, name, description, show_to_client, case when due_on is null then null else greatest(due_on - ${base}::date, 0) end as offset_days
      from milestones where project_id = ${projectId} order by position, id`;
    for (const [i, m] of ms.entries()) {
      const [tm] = await sql`insert into plan_template_milestones (template_id, position, name, description, offset_days, show_to_client)
                             values (${id}, ${i + 1}, ${m.name}, ${m.description}, ${m.offset_days}, ${m.show_to_client}) returning id`;
      const titles = await sql<{ title: string }[]>`select title from tasks where milestone_id = ${m.id} order by created_at, id`;
      for (const [j, k] of titles.entries()) {
        await sql`insert into plan_template_tasks (template_milestone_id, position, title) values (${tm.id}, ${j + 1}, ${k.title})`;
      }
    }
    return id;
  });
}

/**
 * Adds a template's milestones to the end of a project's plan, with target dates counted from `startOn` (none without
 * one), and its tasks to the backlog under each, unassigned. Returns what was added, or null if the template is gone.
 */
export async function applyTemplate(projectId: number, templateId: number, startOn: string | null, byUserId: number) {
  const t = await getTemplate(templateId);
  if (!t) return null;
  return db().begin(async (sql) => {
    const [p] = await sql`select client_id from projects where id = ${projectId}`;
    const [{ last }] = await sql`select coalesce(max(position), 0)::int as last from milestones where project_id = ${projectId}`;
    let tasks = 0;
    for (const [i, m] of t.milestones.entries()) {
      const [row] = await sql`
        insert into milestones (project_id, position, name, description, show_to_client, due_on)
        values (${projectId}, ${last + i + 1}, ${m.name}, ${m.description}, ${m.show_to_client},
                ${startOn && m.offset_days != null ? sql`${startOn}::date + ${m.offset_days}::int` : null})
        returning id`;
      for (const title of m.tasks) {
        await sql`insert into tasks (title, status, client_id, project_id, milestone_id, created_by)
                  values (${title}, 'backlog', ${p.client_id}, ${projectId}, ${row.id}, ${byUserId})`;
        tasks++;
      }
    }
    return { name: t.name, milestones: t.milestones.length, tasks };
  });
}

/** "Added 4 milestones and 12 tasks from Website build. The tasks are in the backlog, unassigned." */
export function describeAdded(a: { name: string; milestones: number; tasks: number }) {
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  return `Added ${n(a.milestones, 'milestone')}${a.tasks ? ` and ${n(a.tasks, 'task')}` : ''} from ${a.name}.${a.tasks ? ' The tasks are in the backlog, unassigned.' : ''}`;
}

export async function renameTemplate(id: number, name: string) {
  await db()`update plan_templates set name = ${name}, updated_at = now() where id = ${id}`;
}

export async function deleteTemplate(id: number) {
  await db()`delete from plan_templates where id = ${id}`;
}
