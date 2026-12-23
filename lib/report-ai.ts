import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { db } from './db';
import { todayISO } from './format';
import { PRIORITIES } from './labels';
import { weekLabel, type NewSuggestion, type WeeklyReport } from './weekly';
import { teamWorkload } from './workload';

// Reads a weekly report with Claude and proposes changes to Hub: tasks to create, open tasks to mark done, and client
// work to log. Nothing is changed here: the suggestions are stored and a person applies or dismisses each one.
// Off unless ANTHROPIC_API_KEY is set. The report text is sent to Anthropic's API; logins never belong in reports.

export const aiOn = () => !!process.env.ANTHROPIC_API_KEY;

const MODEL = 'claude-opus-5-5';

const SYSTEM = `You help BeamX Solutions, a small web agency in Nigeria, keep its work tracker (called Hub) in step with the weekly reports its team members write. You read one report and propose changes for a person to review and approve. Nothing you propose happens until they approve it, so propose what a careful project manager would, and leave out anything you are unsure about.

There are four kinds of suggestion:

- complete_task: the report says some work is finished, and it matches one of the open tasks listed. Set task_id to that task. Use the task's own title as the title.
- create_task: the report names work still to do (a backlog item, a next step, something in progress, or a blocker someone must act on) and no open task already covers it. Write a short title that starts with a verb, e.g. "Deploy the NBA Calculator assistant to production". Put any useful context from the report in detail. assignee_id is the report's author unless the report says someone else will do it. Set due_on (YYYY-MM-DD) only when the report gives a date or deadline. Priority is normal unless the report signals urgency.
- complete_milestone: a milestone in a project plan (listed below) is finished: the report says so, or it finishes the milestone's last open tasks. Set milestone_id, and use the milestone's name as the title. Leave out milestones the report does not clearly finish.
- log_work: finished work for a client that no open task covers, worth recording in that client's work log. Write one plain sentence in the past tense that the client could read, e.g. "Added SCN change requests to the mobile and web apps." Group closely related bullets into one line; aim for at most three per client.

For create_task, place the task in the project plan when the report makes clear where it belongs: set project_id to the project and milestone_id to the milestone it falls under (usually the project's current, first unfinished milestone, unless the report names another). The client must then be that project's client. Leave both null when unsure or when the project has no plan. For assignee_id, prefer a person the report names as doing the work; otherwise the author, unless the author has no tasks in that milestone and someone else clearly owns it (the milestone's people are listed), in which case suggest that person and say why in assignee_reason (e.g. "has 3 of the tasks in Build"). If the person you would suggest (not one the report names) is away 3 or more days in the next week or has less than 8 hours free, suggest whoever has clearly the most free time instead (preferring people with tasks in that milestone), and say why in assignee_reason (e.g. "Obi is away 3 days in the next week; Ada has the most free time (30 h, 2 open tasks)"). assignee_reason is an empty string when the suggested person is the author.

Match the report's project names to the clients listed: names may differ slightly ("Velvet Palms" is the client "Velvet Palm"; a product name may be one of a client's projects). Work on BeamX's own products and website is internal: use client_id null, and never log_work for it. Never invent work the report does not mention, and never propose a task that duplicates an open task. In reason, quote the short phrase from the report that the suggestion comes from. If nothing needs doing, return an empty list.`;

const nullableInt = { anyOf: [{ type: 'integer' }, { type: 'null' }] };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['suggestions'],
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'title', 'detail', 'reason', 'client_id', 'task_id', 'assignee_id', 'due_on', 'priority', 'project_id', 'milestone_id', 'assignee_reason'],
        properties: {
          kind: { type: 'string', enum: ['create_task', 'complete_task', 'log_work', 'complete_milestone'] },
          project_id: nullableInt,
          milestone_id: nullableInt,
          assignee_reason: { type: 'string' },
          title: { type: 'string' },
          detail: { type: 'string' },
          reason: { type: 'string' },
          client_id: nullableInt,
          task_id: nullableInt,
          assignee_id: nullableInt,
          due_on: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          priority: { type: 'string', enum: [...PRIORITIES] },
        },
      },
    },
  },
};

const Out = z.object({
  suggestions: z.array(z.object({
    kind: z.enum(['create_task', 'complete_task', 'log_work', 'complete_milestone']),
    // Newer fields: read leniently, so an answer without them still works.
    project_id: z.number().int().nullable().default(null),
    milestone_id: z.number().int().nullable().default(null),
    assignee_reason: z.string().default(''),
    title: z.string(),
    detail: z.string(),
    reason: z.string(),
    client_id: z.number().int().nullable(),
    task_id: z.number().int().nullable(),
    assignee_id: z.number().int().nullable(),
    due_on: z.string().nullable(),
    priority: z.enum(PRIORITIES),
  })),
});

/** Asks Claude for suggestions. Ids it returns are checked against the database; anything that doesn't fit is dropped or cleared. */
export async function suggestFromReport(report: WeeklyReport): Promise<{ items: NewSuggestion[] } | { error: string }> {
  const sql = db();
  const [clients, projects, staff, tasks, milestones, workload] = await Promise.all([
    sql<{ id: number; name: string }[]>`select id, name from clients where status <> 'archived' order by lower(name)`,
    sql<{ id: number; client_id: number | null; name: string }[]>`select id, client_id, name from projects where status = 'active' order by lower(name)`,
    sql<{ id: number; name: string; role: string }[]>`select id, name, role from users where kind = 'staff' and active order by lower(name)`,
    sql<{ id: number; title: string; status: string; client_id: number | null; assignee_id: number | null; due_on: Date | null; milestone_id: number | null }[]>`
      select id, title, status, client_id, assignee_id, due_on, milestone_id from tasks where status <> 'done' order by id limit 300`,
    // Unfinished milestones of active projects, with their task counts and who has their tasks.
    sql<{ id: number; project_id: number; name: string; due_on: Date | null; total: number; done: number; people: string | null }[]>`
      select m.id, m.project_id, m.name, m.due_on,
        (select count(*)::int from tasks t where t.milestone_id = m.id) as total,
        (select count(*)::int from tasks t where t.milestone_id = m.id and t.status = 'done') as done,
        (select string_agg(x.name || ' ' || x.n, ', ') from (select u.name, count(*) as n from task_assignees ta
           join tasks t on t.id = ta.task_id join users u on u.id = ta.user_id where t.milestone_id = m.id group by u.name order by count(*) desc) x) as people
      from milestones m join projects p on p.id = m.project_id
      where m.completed_at is null and p.status = 'active' order by p.id, m.position, m.id limit 200`,
    teamWorkload(),
  ]);
  const load = new Map(workload.map((l) => [l.id, l]));
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const staffName = new Map(staff.map((s) => [s.id, s.name]));

  const context = [
    `Today is ${todayISO()} (Africa/Lagos).`,
    `The report is by ${report.author_name} (team member id ${report.user_id}), ${weekLabel(report.week_of).toLowerCase()}.`,
    '',
    'Clients (id: name, then their projects as project id: name):',
    ...clients.map((c) => {
      const ps = projects.filter((p) => p.client_id === c.id).map((p) => `${p.id}: ${p.name}`);
      return `${c.id}: ${c.name}${ps.length ? ` (projects: ${ps.join('; ')})` : ''}`;
    }),
    `BeamX's own projects (internal, client_id null): ${projects.filter((p) => p.client_id === null).map((p) => `${p.id}: ${p.name}`).join('; ') || '(none)'}`,
    '',
    'Unfinished milestones, in plan order (milestone id: project | name | tasks done/total | target date | who has its tasks):',
    ...(milestones.length ? milestones.map((m) => [
      `${m.id}: ${projects.find((p) => p.id === m.project_id)?.name ?? ''}`, m.name, `${m.done}/${m.total}`,
      m.due_on ? m.due_on.toISOString().slice(0, 10) : '', m.people ?? 'nobody',
    ].join(' | ')) : ['(none)']),
    '',
    'Team, with their next 7 days (id: name | open tasks | due by then | meeting hours | days away | free working hours of 40):',
    ...staff.map((s) => {
      const l = load.get(s.id);
      return [`${s.id}: ${s.name}${s.role === 'admin' ? ' (admin)' : ''}`, ...(l ? [l.openTasks, l.dueSoon, l.meetingHours, l.daysAway, l.freeHours] : [])].join(' | ');
    }),
    '',
    'Open tasks (id: title | client | assignee | status | due | milestone id):',
    ...(tasks.length ? tasks.map((t) => [
      `${t.id}: ${t.title}`, t.client_id ? clientName.get(t.client_id) ?? '' : 'internal',
      t.assignee_id ? staffName.get(t.assignee_id) ?? '' : 'unassigned', t.status, t.due_on ? t.due_on.toISOString().slice(0, 10) : '',
      t.milestone_id ?? '',
    ].join(' | ')) : ['(none)']),
  ].join('\n');

  let text: string;
  try {
    const client = new Anthropic({ timeout: 110_000, maxRetries: 1 });
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: `${context}\n\n<report>\n${report.body}\n</report>` }],
    });
    if (res.stop_reason === 'refusal') return { error: 'Claude declined to read this report. Add the tasks by hand.' };
    if (res.stop_reason === 'max_tokens') return { error: 'The report is too long for one pass. Try again with a shorter report.' };
    text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'The Claude API key is not valid. An admin needs to check ANTHROPIC_API_KEY.' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'Claude is busy right now. Try again in a minute.' };
    if (e instanceof Anthropic.APIConnectionTimeoutError) return { error: 'Claude took too long to answer. Try again.' };
    if (e instanceof Anthropic.APIError) return { error: `Claude could not read the report (error ${e.status ?? 'unknown'}). Try again.` };
    throw e;
  }

  let parsed: z.infer<typeof Out>;
  try {
    parsed = Out.parse(JSON.parse(text));
  } catch {
    return { error: 'Claude’s answer could not be read. Try again.' };
  }

  const openTask = new Map(tasks.map((t) => [t.id, t]));
  const openMilestone = new Map(milestones.map((m) => [m.id, m]));
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const items: NewSuggestion[] = [];
  const seenTask = new Set<number>(), seenMilestone = new Set<number>();
  for (const s of parsed.suggestions.slice(0, 40)) {
    let clientId = s.client_id && clientName.has(s.client_id) ? s.client_id : null;
    if (s.kind === 'complete_milestone') {
      const m = s.milestone_id ? openMilestone.get(s.milestone_id) : undefined;
      if (!m || seenMilestone.has(m.id)) continue;
      seenMilestone.add(m.id);
      items.push({ kind: 'complete_milestone', title: m.name, detail: null, reason: s.reason.slice(0, 500) || null, client_id: projectById.get(m.project_id)?.client_id ?? null, task_id: null, assignee_id: null, due_on: null, priority: 'normal', project_id: m.project_id, milestone_id: m.id });
      continue;
    }
    if (s.kind === 'complete_task') {
      const t = s.task_id ? openTask.get(s.task_id) : undefined;
      if (!t || seenTask.has(t.id)) continue;
      seenTask.add(t.id);
      items.push({ kind: 'complete_task', title: t.title, detail: null, reason: s.reason.slice(0, 500) || null, client_id: t.client_id, task_id: t.id, assignee_id: null, due_on: null, priority: 'normal' });
      continue;
    }
    const title = s.title.trim().slice(0, 160);
    if (title.length < 3 || (s.kind === 'log_work' && !clientId)) continue;
    const due = s.due_on && /^\d{4}-\d{2}-\d{2}$/.test(s.due_on) && !Number.isNaN(Date.parse(s.due_on)) ? s.due_on : null;
    // A task placed in a plan: the milestone must be one of the project's, and the client is the project's.
    let projectId: number | null = null, milestoneId: number | null = null;
    if (s.kind === 'create_task') {
      const m = s.milestone_id ? openMilestone.get(s.milestone_id) : undefined;
      const p = projectById.get(m?.project_id ?? s.project_id ?? 0);
      if (p) { projectId = p.id; milestoneId = m && m.project_id === p.id ? m.id : null; clientId = p.client_id; }
    }
    const assigneeId = s.kind === 'create_task' ? (s.assignee_id && staffName.has(s.assignee_id) ? s.assignee_id : report.user_id) : null;
    items.push({
      kind: s.kind, title, detail: s.detail.trim().slice(0, 4000) || null, reason: s.reason.trim().slice(0, 500) || null,
      client_id: clientId, task_id: null, assignee_id: assigneeId,
      assignee_reason: assigneeId && assigneeId !== report.user_id ? s.assignee_reason.trim().slice(0, 200) || null : null,
      due_on: s.kind === 'create_task' ? due : null, priority: s.priority, project_id: projectId, milestone_id: milestoneId,
    });
  }
  return { items };
}
