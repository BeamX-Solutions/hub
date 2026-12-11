import 'server-only';
import { db } from './db';
import { logActivity } from './activity';
import { sendMail } from './email';
import { fmtDay, fmtDayYear, todayISO } from './format';
import type { Priority } from './labels';
import { recordTaskDone, userEmail } from './notify';
import { getProject } from './clients';
import { getMilestone, markMilestone } from './milestones';
import { createTask, getTask, setTaskStatus } from './tasks';

// Weekly reports: each team member writes one a week, dated the Monday it is written (BeamX writes them on Mondays).
// Claude can read a report and suggest actions (lib/report-ai.ts); applySuggestion makes the change once a person agrees.

export type WeeklyReport = {
  id: number;
  user_id: number;
  author_name: string;
  week_of: Date;
  body: string;
  suggested_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type SuggestionKind = 'create_task' | 'complete_task' | 'log_work' | 'complete_milestone';

export type Suggestion = {
  id: number;
  report_id: number;
  kind: SuggestionKind;
  title: string;
  detail: string | null;
  reason: string | null;
  client_id: number | null;
  client_name: string | null;
  task_id: number | null;
  task_title: string | null;
  task_status: string | null;
  assignee_id: number | null;
  assignee_name: string | null;
  /** Why that person was suggested, e.g. "Has the other tasks in Build". */
  assignee_reason: string | null;
  /** create_task: the project and milestone to put it under. complete_milestone: the milestone to mark done. */
  project_id: number | null;
  project_name: string | null;
  milestone_id: number | null;
  milestone_name: string | null;
  milestone_done: boolean | null;
  due_on: Date | null;
  priority: Priority;
  status: 'pending' | 'applied' | 'dismissed';
  result_task_id: number | null;
  decided_by_name: string | null;
  decided_at: Date | null;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The Monday on or before an ISO date (YYYY-MM-DD). */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}

/** This week's Monday in Lagos. */
export const thisMonday = () => mondayOf(todayISO());

export const weekLabel = (weekOf: Date | string) => `Week of ${fmtDayYear(typeof weekOf === 'string' ? `${weekOf}T00:00:00Z` : weekOf)}`;

const select = (sql: ReturnType<typeof db>) => sql`
  select r.*, u.name as author_name from weekly_reports r join users u on u.id = r.user_id`;

export async function getReport(id: number): Promise<WeeklyReport | null> {
  const sql = db();
  const [row] = await sql<WeeklyReport[]>`${select(sql)} where r.id = ${id}`;
  return row ?? null;
}

export async function reportFor(userId: number, weekOf: string): Promise<WeeklyReport | null> {
  const sql = db();
  const [row] = await sql<WeeklyReport[]>`${select(sql)} where r.user_id = ${userId} and r.week_of = ${weekOf}`;
  return row ?? null;
}

/** Reports from the last `weeks` weeks, newest week first, then by name. */
export async function listReports(weeks = 12): Promise<WeeklyReport[]> {
  const sql = db();
  return sql<WeeklyReport[]>`${select(sql)}
    where r.week_of > ${thisMonday()}::date - make_interval(weeks => ${weeks})
    order by r.week_of desc, lower(u.name)`;
}

export async function createReport(userId: number, weekOf: string, body: string): Promise<number | null> {
  const [row] = await db()`insert into weekly_reports (user_id, week_of, body) values (${userId}, ${weekOf}, ${body})
                           on conflict (user_id, week_of) do nothing returning id`;
  return row?.id ?? null;
}

export async function updateReport(id: number, body: string) {
  await db()`update weekly_reports set body = ${body}, updated_at = now() where id = ${id}`;
}

export async function deleteReport(id: number) {
  await db()`delete from weekly_reports where id = ${id}`;
}

/**
 * A first draft built from what Hub already knows about this person's week: work they finished or logged since the
 * Monday before the report's week (grouped by client), and the open tasks assigned to them as the backlog.
 */
export async function draftFromHub(userId: number, weekOf: string): Promise<string> {
  const sql = db();
  const from = new Date(`${weekOf}T00:00:00+01:00`);
  from.setUTCDate(from.getUTCDate() - 7);
  const [done, open] = await Promise.all([
    sql<{ client_name: string | null; project_name: string | null; kind: string; summary: string; detail: string | null }[]>`
      select c.name as client_name, p.name as project_name, a.kind, a.summary, a.detail
      from activity a left join clients c on c.id = a.client_id
      left join tasks tk on tk.id = a.task_id left join projects p on p.id = tk.project_id
      where a.actor_id = ${userId} and a.created_at >= ${from} and a.kind in ('task_done', 'work_logged', 'renewed', 'milestone_done')
      order by c.name nulls last, p.name nulls first, a.created_at`,
    sql<{ title: string; client_name: string | null; project_name: string | null; due_on: Date | null; status: string }[]>`
      select t.title, c.name as client_name, p.name as project_name, t.due_on, t.status
      from tasks t left join clients c on c.id = t.client_id left join projects p on p.id = t.project_id
      where exists (select 1 from task_assignees ta where ta.task_id = t.id and ta.user_id = ${userId}) and t.status <> 'done'
      order by (t.due_on is null), t.due_on, t.created_at limit 40`,
  ]);
  if (!done.length && !open.length) return '';

  const lines: string[] = ['## Tasks', ''];
  const groups = new Map<string, string[]>();
  for (const a of done) {
    // Grouped by client, and by project where the task had one ("Acme Bakery · Website"), so the plan can be matched.
    const g = a.client_name ? (a.project_name ? `${a.client_name} · ${a.project_name}` : a.client_name) : 'BeamX (internal)';
    const text = a.kind === 'task_done' ? a.summary.replace(/^Completed:\s*/, '') : a.summary;
    groups.set(g, [...(groups.get(g) ?? []), `- ${text}${a.detail ? `. ${a.detail}` : ''}`]);
  }
  if (!groups.size) lines.push('### Project or client', '- ', '');
  for (const [g, items] of groups) lines.push(`### ${g}`, ...items, '');
  lines.push('## Backlog');
  if (!open.length) lines.push('- ');
  for (const t of open) {
    const bits = [t.client_name, t.project_name, t.status === 'in_progress' ? 'in progress' : null, t.due_on ? `due ${fmtDay(t.due_on)}` : null].filter(Boolean);
    lines.push(`- ${t.title}${bits.length ? ` (${bits.join(', ')})` : ''}`);
  }
  return lines.join('\n') + '\n';
}

/** Who has and hasn't written a report for a week. Only active staff who have finished signing up are expected. */
export async function weekRoster(weekOf: string) {
  return db()<{ id: number; name: string; report_id: number | null }[]>`
    select u.id, u.name, r.id as report_id
    from users u left join weekly_reports r on r.user_id = u.id and r.week_of = ${weekOf}
    where u.kind = 'staff' and u.active and (u.password_hash is not null or r.id is not null)
    order by (r.id is null), lower(u.name)`;
}

// ---- suggestions

export async function listSuggestions(reportId: number): Promise<Suggestion[]> {
  return db()<Suggestion[]>`
    select s.*, c.name as client_name, t.title as task_title, t.status as task_status,
           a.name as assignee_name, d.name as decided_by_name, p.name as project_name, m.name as milestone_name,
           m.completed_at is not null as milestone_done
    from report_suggestions s
    left join clients c on c.id = s.client_id
    left join tasks t on t.id = s.task_id
    left join users a on a.id = s.assignee_id
    left join users d on d.id = s.decided_by
    left join projects p on p.id = s.project_id
    left join milestones m on m.id = s.milestone_id
    where s.report_id = ${reportId}
    order by case s.kind when 'complete_task' then 0 when 'create_task' then 1 when 'log_work' then 2 else 3 end, s.id`;
}

export type NewSuggestion = {
  kind: SuggestionKind; title: string; detail: string | null; reason: string | null;
  client_id: number | null; task_id: number | null; assignee_id: number | null; due_on: string | null; priority: Priority;
  project_id?: number | null; milestone_id?: number | null; assignee_reason?: string | null;
};

/**
 * Replaces the report's pending suggestions with a fresh set. Applied and dismissed ones stay as a record.
 * `byClaude` marks the report as read by Claude (suggested_at); Hub's own rules (lib/report-rules.ts) leave it alone.
 */
export async function replaceSuggestions(reportId: number, items: NewSuggestion[], byClaude = true) {
  await db().begin(async (sql) => {
    await sql`delete from report_suggestions where report_id = ${reportId} and status = 'pending'`;
    for (const s of items) {
      await sql`insert into report_suggestions (report_id, kind, title, detail, reason, client_id, task_id, assignee_id, due_on, priority,
                                                project_id, milestone_id, assignee_reason)
                values (${reportId}, ${s.kind}, ${s.title}, ${s.detail}, ${s.reason}, ${s.client_id}, ${s.task_id}, ${s.assignee_id}, ${s.due_on}, ${s.priority},
                        ${s.project_id ?? null}, ${s.milestone_id ?? null}, ${s.assignee_reason ?? null})`;
    }
    if (byClaude) await sql`update weekly_reports set suggested_at = now() where id = ${reportId}`;
  });
}

export async function getSuggestion(id: number): Promise<Suggestion | null> {
  const [row] = await db()<Suggestion[]>`
    select s.*, null::text as client_name, null::text as task_title, null::text as task_status, null::text as assignee_name,
           null::text as decided_by_name, null::text as project_name, null::text as milestone_name, null::boolean as milestone_done
    from report_suggestions s where s.id = ${id}`;
  return row ?? null;
}

export async function dismissSuggestion(id: number, byUserId: number) {
  await db()`update report_suggestions set status = 'dismissed', decided_by = ${byUserId}, decided_at = now()
             where id = ${id} and status = 'pending'`;
}

/** The fields a person can change before applying. */
export type SuggestionEdits = {
  title: string; clientId: number | null; assigneeId: number | null; dueOn: string | null; priority: Priority; showToClient: boolean;
  /** create_task: the project and milestone to put it under (the client is then the project's). */
  projectId: number | null; milestoneId: number | null;
};

/**
 * Makes the change a suggestion describes. The suggestion is claimed first (pending → applied), so clicking twice or
 * "Apply all" racing a single Apply can't create the same task twice. Returns a message for the person.
 */
export async function applySuggestion(s: Suggestion, e: SuggestionEdits, me: { id: number; name: string }, report: WeeklyReport): Promise<{ ok: string } | { error: string }> {
  const sql = db();
  const [claimed] = await sql`update report_suggestions set status = 'applied', decided_by = ${me.id}, decided_at = now(),
                                title = ${e.title}, client_id = ${e.clientId}, assignee_id = ${e.assigneeId}, due_on = ${e.dueOn}, priority = ${e.priority},
                                project_id = ${s.kind === 'create_task' ? e.projectId : s.project_id},
                                milestone_id = ${s.kind === 'create_task' ? e.milestoneId : s.milestone_id}
                              where id = ${s.id} and status = 'pending' returning id`;
  if (!claimed) return { error: 'That suggestion has already been dealt with.' };
  const undo = () => sql`update report_suggestions set status = 'pending', decided_by = null, decided_at = null where id = ${s.id}`;

  if (s.kind === 'complete_task') {
    const task = s.task_id ? await getTask(s.task_id) : null;
    if (!task) { await undo(); return { error: 'That task no longer exists. Dismiss this suggestion.' }; }
    if (await setTaskStatus(task.id, 'done', me.id)) await recordTaskDone(task, me.id);
    return { ok: `Marked “${task.title}” as done.` };
  }

  if (s.kind === 'complete_milestone') {
    const m = s.milestone_id ? await getMilestone(s.milestone_id) : null;
    const project = m && (await getProject(m.project_id));
    if (!m || !project) { await undo(); return { error: 'That milestone no longer exists. Dismiss this suggestion.' }; }
    const out = await markMilestone(m, project, true, me.id);
    return { ok: out ? `Marked the milestone “${m.name}” on ${project.name} as done.${out.forClient ? ' It is in the client’s work log.' : ''}` : `“${m.name}” was already done.` };
  }

  if (s.kind === 'log_work') {
    if (!e.clientId) { await undo(); return { error: 'Choose the client this work was for.' }; }
    await logActivity({ clientId: e.clientId, actorId: report.user_id, kind: 'work_logged', summary: e.title, clientVisible: e.showToClient });
    return { ok: 'Added to the client’s work log.' };
  }

  // A task on a project belongs to the project's client; a project or milestone deleted since the suggestion is dropped.
  const project = e.projectId ? await getProject(e.projectId) : null;
  const milestone = project && e.milestoneId ? await getMilestone(e.milestoneId) : null;
  const placed = {
    projectId: project?.id ?? null, milestoneId: milestone && milestone.project_id === project?.id ? milestone.id : null,
    clientId: project ? project.client_id : e.clientId,
  };
  const id = await taskFromReport({ ...e, ...placed, detail: s.detail, showToClient: true }, me, report);
  await sql`update report_suggestions set result_task_id = ${id} where id = ${s.id}`;
  return { ok: `Task created: “${e.title}”.` };
}

type ReportTask = Omit<SuggestionEdits, 'showToClient'> & { detail: string | null; showToClient: boolean };

/** Creates a task that notes which report it came from, and emails the assignee if someone else assigned it. */
async function taskFromReport(f: ReportTask, me: { id: number; name: string }, report: WeeklyReport): Promise<number> {
  const source = `From ${report.author_name}’s weekly report (${weekLabel(report.week_of).toLowerCase()}).`;
  const id = await createTask({
    title: f.title, description: [f.detail, source].filter(Boolean).join('\n\n'), status: 'todo', priority: f.priority,
    assigneeIds: f.assigneeId ? [f.assigneeId] : [], clientId: f.clientId, requestId: null, projectId: f.projectId, milestoneId: f.milestoneId, dueOn: f.dueOn, showToClient: f.showToClient, createdBy: me.id,
  });
  if (f.assigneeId && f.assigneeId !== me.id) {
    await sendMail({
      to: (await userEmail(f.assigneeId)) ?? [],
      subject: `[BeamX Hub] Assigned to you: ${f.title}`,
      heading: f.title,
      lines: [`${me.name} assigned you a task from ${report.author_name}’s weekly report.`],
      action: { label: 'Open task', path: `/team/tasks/${id}` },
    });
  }
  return id;
}

/** "Add a task" on a report page: makes the task and records it with the report's applied suggestions. */
export async function addTaskFromReport(f: ReportTask, me: { id: number; name: string }, report: WeeklyReport): Promise<number> {
  const id = await taskFromReport(f, me, report);
  await db()`insert into report_suggestions (report_id, kind, title, detail, client_id, assignee_id, due_on, priority, status,
                                             result_task_id, decided_by, decided_at, project_id, milestone_id)
             values (${report.id}, 'create_task', ${f.title}, ${f.detail}, ${f.clientId}, ${f.assigneeId}, ${f.dueOn}, ${f.priority},
                     'applied', ${id}, ${me.id}, now(), ${f.projectId}, ${f.milestoneId})`;
  return id;
}

/** On Mondays, emails each team member who hasn't written this week's report yet. Sent once per week. */
export async function remindAboutWeeklyReports(): Promise<number> {
  const monday = thisMonday();
  if (todayISO() !== monday) return 0;
  const claimed = await db()`insert into settings (key, value) values ('weekly_reminded', ${monday})
    on conflict (key) do update set value = excluded.value where settings.value <> excluded.value returning key`;
  if (!claimed.length) return 0;
  const missing = (await weekRoster(monday)).filter((p) => !p.report_id);
  for (const p of missing) {
    await sendMail({
      to: (await userEmail(p.id)) ?? [],
      subject: '[BeamX Hub] Time for your weekly report',
      heading: 'Your weekly report',
      lines: ['It’s Monday: write up last week and what’s next. Hub has started a draft from your tasks and work log.'],
      action: { label: 'Write it', path: '/team/weekly/new' },
    });
  }
  return missing.length;
}
