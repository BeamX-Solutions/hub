'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff, type Session } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { PRIORITIES } from '@/lib/labels';
import { resolvePlan } from '@/lib/milestones';
import { aiOn, suggestFromReport } from '@/lib/report-ai';
import { suggestByRules } from '@/lib/report-rules';
import { getUser } from '@/lib/users';
import { firstError, v } from '@/lib/validation';
import {
  addTaskFromReport, applySuggestion, createReport, deleteReport, dismissSuggestion, getReport, getSuggestion, listSuggestions, mondayOf,
  replaceSuggestions, reportFor, thisMonday, updateReport, type Suggestion, type SuggestionEdits, type WeeklyReport,
} from '@/lib/weekly';

const body = z.string().trim().min(1, 'Write your report first.').max(50_000, 'That report is too long. Keep it under 50,000 characters.');

// Logins belong in the Vault: reports are read by the whole team and may be sent to Claude.
const SECRET = /\b(password|passwd|pwd|passcode|api[ _-]?key|secret[ _-]?key|token)\s*[:=]\s*(?!.*vault)(?=\S*[\d!@#$%^&*_+=~?])\S{6,}(\s|$)/im;

/** The author and admins can manage a report (run suggestions, apply them, delete it). */
const canManage = (r: WeeklyReport, me: Session) => r.user_id === me.id || me.isAdmin;

const revalidate = (id?: number) => {
  revalidatePath('/team/weekly');
  if (id) revalidatePath(`/team/weekly/${id}`);
};

/** Reads the report with Hub's own rules (no Claude) and replaces its pending suggestions. Returns how many it found. */
async function readWithRules(id: number): Promise<number> {
  const r = await getReport(id);
  if (!r) return 0;
  const items = await suggestByRules(r);
  await replaceSuggestions(r.id, items, false);
  return items.length;
}

/** Writes a new report, or saves an edit to your own. */
export async function saveReport(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const parsed = body.safeParse(String(form.get('body') ?? '').replace(/\r\n?/g, '\n'));
  if (!parsed.success) return fail(firstError(parsed.error));
  if (SECRET.test(parsed.data)) return fail('This looks like it contains a password or key. Keep logins in the Vault.');

  const id = intOrNull(form, 'id');
  if (id) {
    const r = await getReport(id);
    if (!r) return fail('That report has been deleted.');
    if (r.user_id !== me.id) return fail('Only the person who wrote a report can edit it.');
    await updateReport(id, parsed.data);
    const found = await readWithRules(id);
    revalidate(id);
    redirect(`/team/weekly/${id}?saved=1&found=${found}`);
  }

  const day = String(form.get('week') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return fail('Pick the week this report is for.');
  const week = mondayOf(day);
  if (week > thisMonday()) return fail('That week hasn’t started yet.');
  const newId = await createReport(me.id, week, parsed.data);
  if (!newId) {
    const existing = await reportFor(me.id, week);
    return fail(`You already have a report for that week. Open it from the list to edit it${existing ? ` (report ${existing.id})` : ''}.`);
  }
  const found = await readWithRules(newId);
  revalidate(newId);
  redirect(`/team/weekly/${newId}?saved=1&found=${found}`);
}

export async function deleteReportAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getReport(Number(form.get('id')));
  if (!r) return fail('That report has been deleted.');
  if (!canManage(r, me)) return fail('Only the author or an admin can delete a report.');
  await deleteReport(r.id);
  revalidate();
  redirect('/team/weekly?deleted=1');
}

/** Sends the report to Claude and stores what it suggests. Replaces earlier pending suggestions. */
export async function suggestActions(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getReport(Number(form.get('id')));
  if (!r) return fail('That report has been deleted.');
  if (!canManage(r, me)) return fail('Only the author or an admin can do this.');
  if (!aiOn()) return fail('Suggestions are off: an admin needs to set ANTHROPIC_API_KEY.');
  if (!r.body.trim()) return fail('The report is empty.');
  const out = await suggestFromReport(r);
  if ('error' in out) return fail(out.error);
  await replaceSuggestions(r.id, out.items);
  revalidate(r.id);
  return success(out.items.length
    ? `Claude suggested ${out.items.length} change${out.items.length === 1 ? '' : 's'}. Check each one, then apply or dismiss it.`
    : 'Claude found nothing to change in Hub for this report.');
}

/** Reads the report again with Hub's own rules, e.g. for a report written before they existed. */
export async function checkReport(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getReport(Number(form.get('id')));
  if (!r) return fail('That report has been deleted.');
  if (!canManage(r, me)) return fail('Only the author or an admin can do this.');
  const found = await readWithRules(r.id);
  revalidate(r.id);
  redirect(`/team/weekly/${r.id}?did=checked&n=${found}`);
}

/** "Add a task" on the report page, for anything the suggestions missed. */
export async function addReportTask(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getReport(Number(form.get('id')));
  if (!r) return fail('That report has been deleted.');
  if (!canManage(r, me)) return fail('Only the author or an admin can add tasks from this report.');
  const parsed = z.object({
    title: v.title, dueOn: v.dueOn, priority: z.enum(PRIORITIES, { message: 'Choose a priority.' }),
    detail: z.string().trim().max(4000, 'Keep the details under 4,000 characters.'),
  }).safeParse({
    title: form.get('title') ?? '', dueOn: form.get('dueOn') ?? '', priority: form.get('priority') ?? 'normal', detail: form.get('detail') ?? '',
  });
  if (!parsed.success) return fail(firstError(parsed.error));
  let clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  const plan = await resolvePlan(String(form.get('plan') ?? ''));
  if (typeof plan === 'string') return fail(plan);
  if (plan) clientId = plan.clientId; // a task on a project belongs to that project's client
  const assigneeId = intOrNull(form, 'assigneeId');
  if (assigneeId) {
    const a = await getUser(assigneeId);
    if (!a || a.kind !== 'staff' || !a.active) return fail('Choose an active team member to assign it to.');
  }
  await addTaskFromReport({
    title: parsed.data.title, detail: parsed.data.detail || null, dueOn: parsed.data.dueOn, priority: parsed.data.priority,
    clientId, assigneeId, showToClient: form.get('showToClient') === 'on', projectId: plan?.projectId ?? null, milestoneId: plan?.milestoneId ?? null,
  }, me, r);
  revalidate(r.id);
  revalidatePath('/team/tasks');
  revalidatePath('/team');
  redirect(`/team/weekly/${r.id}?did=created`);
}

/** Reads the fields a person may change on a suggestion before applying it. */
async function readEdits(form: FormData, s: Suggestion): Promise<SuggestionEdits | string> {
  const parsed = z.object({
    title: v.title, dueOn: v.dueOn, priority: z.enum(PRIORITIES, { message: 'Choose a priority.' }),
  }).safeParse({
    title: form.get('title') ?? s.title,
    dueOn: form.get('dueOn') ?? (s.due_on ? new Date(s.due_on).toISOString().slice(0, 10) : ''),
    priority: form.get('priority') ?? s.priority,
  });
  if (!parsed.success) return firstError(parsed.error);
  let clientId = form.has('clientId') ? intOrNull(form, 'clientId') : s.client_id;
  if (clientId && !(await getClient(clientId))) return 'That client no longer exists.';
  // "Project" on a new task: a project or one of its milestones. It decides the client.
  let projectId = s.project_id, milestoneId = s.milestone_id;
  if (form.has('plan')) {
    const plan = await resolvePlan(String(form.get('plan')));
    if (typeof plan === 'string') return plan;
    projectId = plan?.projectId ?? null; milestoneId = plan?.milestoneId ?? null;
    if (plan) clientId = plan.clientId;
  }
  const assigneeId = form.has('assigneeId') ? intOrNull(form, 'assigneeId') : s.assignee_id;
  if (assigneeId && assigneeId !== s.assignee_id) {
    const a = await getUser(assigneeId);
    if (!a || a.kind !== 'staff' || !a.active) return 'Choose an active team member to assign it to.';
  }
  const showToClient = form.has('visibility') ? form.get('showToClient') === 'on' : true;
  return { title: parsed.data.title, dueOn: parsed.data.dueOn, priority: parsed.data.priority, clientId, assigneeId, showToClient, projectId, milestoneId };
}

// After a suggestion is dealt with it leaves the pending list (and its form with it), so results are shown on the
// report page from a short code in the address rather than in the form.
const DID = { create_task: 'created', complete_task: 'done', log_work: 'logged', complete_milestone: 'milestone' } as const;

/** Apply or dismiss one suggestion. */
export async function decideSuggestion(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const s = await getSuggestion(Number(form.get('sid')));
  if (!s) return fail('That suggestion no longer exists.');
  const r = await getReport(s.report_id);
  if (!r) return fail('That report has been deleted.');
  if (!canManage(r, me)) return fail('Only the author or an admin can do this.');
  if (s.status !== 'pending') redirect(`/team/weekly/${r.id}?did=stale`);

  if (form.get('op') === 'dismiss') {
    await dismissSuggestion(s.id, me.id);
    revalidate(r.id);
    redirect(`/team/weekly/${r.id}?did=dismissed`);
  }
  const edits = await readEdits(form, s);
  if (typeof edits === 'string') return fail(edits);
  const out = await applySuggestion(s, edits, me, r);
  if ('error' in out) {
    if (out.error.includes('already been dealt with')) redirect(`/team/weekly/${r.id}?did=stale`);
    return fail(out.error);
  }
  revalidate(r.id);
  revalidatePath('/team/tasks');
  revalidatePath('/team');
  redirect(`/team/weekly/${r.id}?did=${DID[s.kind]}`);
}

/** Applies every pending suggestion as Claude wrote it. */
export async function applyAllSuggestions(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getReport(Number(form.get('id')));
  if (!r) return fail('That report has been deleted.');
  if (!canManage(r, me)) return fail('Only the author or an admin can do this.');
  const pending = (await listSuggestions(r.id)).filter((s) => s.status === 'pending');
  let done = 0;
  const problems: string[] = [];
  for (const s of pending) {
    const edits: SuggestionEdits = {
      title: s.title, clientId: s.client_id, assigneeId: s.assignee_id, priority: s.priority, showToClient: true,
      dueOn: s.due_on ? new Date(s.due_on).toISOString().slice(0, 10) : null, projectId: s.project_id, milestoneId: s.milestone_id,
    };
    const out = await applySuggestion(s, edits, me, r);
    if ('error' in out) problems.push(`“${s.title}”: ${out.error}`);
    else done++;
  }
  revalidate(r.id);
  revalidatePath('/team/tasks');
  revalidatePath('/team');
  if (problems.length) return fail(`Applied ${done}. Not applied: ${problems.join(' ')}`);
  redirect(`/team/weekly/${r.id}?did=all&n=${done}`);
}
