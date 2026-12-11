'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff, type Session } from '@/lib/auth';
import { getClient, getProject } from '@/lib/clients';
import { sendMail } from '@/lib/email';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { getMilestone } from '@/lib/milestones';
import { recordTaskDone, userEmail } from '@/lib/notify';
import { getRequest } from '@/lib/requests';
import { createTask, deleteTask, getTask, setTaskStatus, updateTask, type TaskFields } from '@/lib/tasks';
import { getUser } from '@/lib/users';
import { firstError, v } from '@/lib/validation';

/** Reads and checks the task form. Returns the fields or an error message. */
async function readTask(form: FormData, current: number[] = []): Promise<TaskFields | string> {
  const parsed = z.object({
    title: v.title, description: v.body, status: v.taskStatus, priority: v.priority, dueOn: v.dueOn,
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return firstError(parsed.error);

  // Checkboxes (assigneeIds) on the task form; a single select (assigneeId) elsewhere.
  const assigneeIds = [...new Set([...form.getAll('assigneeIds'), ...form.getAll('assigneeId')]
    .map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))];
  // People already on the task may stay even if paused; anyone new must be active staff.
  for (const id of assigneeIds) {
    if (current.includes(id)) continue;
    const a = await getUser(id);
    if (!a || a.kind !== 'staff' || !a.active) return 'Choose active team members to assign it to.';
  }
  let clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return 'That client no longer exists.';
  let requestId = intOrNull(form, 'requestId');
  if (requestId) {
    const r = await getRequest(requestId);
    if (!r) requestId = null;
    else clientId = r.client_id; // a task for a request always belongs to that request's client
  }
  // "Project": "p:<project id>" for the project alone, or "m:<milestone id>" for one of its milestones.
  const plan = String(form.get('plan') ?? '').match(/^([pm]):(\d+)$/);
  let projectId: number | null = null, milestoneId: number | null = null;
  if (plan) {
    if (plan[1] === 'm') {
      const m = await getMilestone(Number(plan[2]));
      if (!m) return 'That milestone no longer exists.';
      milestoneId = m.id; projectId = m.project_id;
    } else projectId = Number(plan[2]);
    const p = await getProject(projectId);
    if (!p) return 'That project no longer exists.';
    if (requestId && clientId !== p.client_id) return 'That request is for a different client than the project. Choose one that matches.';
    clientId = p.client_id; // a task on a project always belongs to that project's client
  }
  return { ...parsed.data, assigneeIds, clientId, requestId, projectId, milestoneId, showToClient: form.get('showToClient') === 'on' };
}

/** Emails each person newly put on the task, except whoever did it. */
async function notifyAssignees(taskId: number, title: string, added: number[], all: number[], me: Session) {
  const people = await Promise.all(all.map(async (id) => ({ id, name: (await getUser(id))?.name ?? '' })));
  for (const id of added) {
    if (id === me.id) continue;
    const withWhom = people.filter((p) => p.id !== id && p.name).map((p) => p.name);
    await sendMail({
      to: (await userEmail(id)) ?? [],
      subject: `[BeamX Hub] Assigned to you: ${title}`,
      heading: title,
      lines: [`${me.name} assigned you a task${withWhom.length ? `, with ${withWhom.join(', ')}` : ''}.`],
      action: { label: 'Open task', path: `/team/tasks/${taskId}` },
    });
  }
}

export async function createTaskAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const t = await readTask(form);
  if (typeof t === 'string') return fail(t);
  const id = await createTask({ ...t, createdBy: me.id });
  if (t.status === 'done') await recordTaskDone({ id, title: t.title, client_id: t.clientId, request_id: t.requestId, show_to_client: t.showToClient }, me.id);
  await notifyAssignees(id, t.title, t.assigneeIds, t.assigneeIds, me);
  if (form.get('another') === '1') {
    revalidatePath('/team/tasks');
    return success(`Added "${t.title}".`);
  }
  // From a project page: back to that project's plan.
  redirect(t.projectId && form.get('back') === `/team/projects/${t.projectId}` ? `/team/projects/${t.projectId}` : '/team/tasks');
}

export async function updateTaskAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const before = await getTask(Number(form.get('id')));
  if (!before) return fail('That task no longer exists.');
  const t = await readTask(form, before.assignee_ids);
  if (typeof t === 'string') return fail(t);
  const finished = await updateTask(before.id, t, me.id);
  if (finished) await recordTaskDone({ id: before.id, title: t.title, client_id: t.clientId, request_id: t.requestId, show_to_client: t.showToClient }, me.id);
  const added = t.assigneeIds.filter((u) => !before.assignee_ids.includes(u));
  if (added.length) await notifyAssignees(before.id, t.title, added, t.assigneeIds, me);
  revalidatePath(`/team/tasks/${before.id}`);
  revalidatePath('/team/tasks');
  for (const p of new Set([before.project_id, t.projectId])) if (p) revalidatePath(`/team/projects/${p}`);
  return success('Task saved.');
}

/** The status dropdown on each card of the board. */
export async function moveTask(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const task = await getTask(Number(form.get('id')));
  if (!task) return fail('That task no longer exists.');
  const status = v.taskStatus.safeParse(form.get('status'));
  if (!status.success) return fail(firstError(status.error));
  if (await setTaskStatus(task.id, status.data, me.id)) await recordTaskDone(task, me.id);
  revalidatePath('/team/tasks');
  revalidatePath('/team');
  return {};
}

/** "Take it": assign an unassigned task to yourself straight from the board. */
export async function takeTask(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const task = await getTask(Number(form.get('id')));
  if (!task) return fail('That task no longer exists.');
  if (task.assignee_ids.length) return fail(`${task.assignee_name ?? 'Someone'} already has this one.`);
  await updateTask(task.id, {
    title: task.title, description: task.description, status: task.status === 'backlog' ? 'todo' : task.status,
    priority: task.priority, assigneeIds: [me.id], clientId: task.client_id, requestId: task.request_id,
    projectId: task.project_id, milestoneId: task.milestone_id,
    dueOn: task.due_on ? new Date(task.due_on).toISOString().slice(0, 10) : null, showToClient: task.show_to_client,
  }, me.id);
  revalidatePath('/team/tasks');
  return {};
}

export async function deleteTaskAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const task = await getTask(Number(form.get('id')));
  if (!task) return fail('That task no longer exists.');
  await deleteTask(task.id);
  redirect('/team/tasks');
}
