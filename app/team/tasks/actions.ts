'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff, type Session } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { sendMail } from '@/lib/email';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { recordTaskDone, userEmail } from '@/lib/notify';
import { getRequest } from '@/lib/requests';
import { createTask, deleteTask, getTask, setTaskStatus, updateTask, type TaskFields } from '@/lib/tasks';
import { getUser } from '@/lib/users';
import { firstError, v } from '@/lib/validation';

/** Reads and checks the task form. Returns the fields or an error message. */
async function readTask(form: FormData, currentAssigneeId: number | null = null): Promise<TaskFields | string> {
  const parsed = z.object({
    title: v.title, description: v.body, status: v.taskStatus, priority: v.priority, dueOn: v.dueOn,
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return firstError(parsed.error);

  const assigneeId = intOrNull(form, 'assigneeId');
  if (assigneeId && assigneeId !== currentAssigneeId) {
    const a = await getUser(assigneeId);
    if (!a || a.kind !== 'staff' || !a.active) return 'Choose an active team member to assign it to.';
  }
  let clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return 'That client no longer exists.';
  let requestId = intOrNull(form, 'requestId');
  if (requestId) {
    const r = await getRequest(requestId);
    if (!r) requestId = null;
    else clientId = r.client_id; // a task for a request always belongs to that request's client
  }
  return { ...parsed.data, assigneeId, clientId, requestId, showToClient: form.get('showToClient') === 'on' };
}

async function notifyAssignee(taskId: number, title: string, assigneeId: number | null, me: Session) {
  if (!assigneeId || assigneeId === me.id) return;
  await sendMail({
    to: (await userEmail(assigneeId)) ?? [],
    subject: `[BeamX Hub] Assigned to you: ${title}`,
    heading: title,
    lines: [`${me.name} assigned you a task.`],
    action: { label: 'Open task', path: `/team/tasks/${taskId}` },
  });
}

export async function createTaskAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const t = await readTask(form);
  if (typeof t === 'string') return fail(t);
  const id = await createTask({ ...t, createdBy: me.id });
  if (t.status === 'done') await recordTaskDone({ id, title: t.title, client_id: t.clientId, request_id: t.requestId, show_to_client: t.showToClient }, me.id);
  await notifyAssignee(id, t.title, t.assigneeId, me);
  if (form.get('another') === '1') {
    revalidatePath('/team/tasks');
    return success(`Added "${t.title}".`);
  }
  redirect('/team/tasks');
}

export async function updateTaskAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const before = await getTask(Number(form.get('id')));
  if (!before) return fail('That task no longer exists.');
  const t = await readTask(form, before.assignee_id);
  if (typeof t === 'string') return fail(t);
  const finished = await updateTask(before.id, t, me.id);
  if (finished) await recordTaskDone({ id: before.id, title: t.title, client_id: t.clientId, request_id: t.requestId, show_to_client: t.showToClient }, me.id);
  if (t.assigneeId !== before.assignee_id) await notifyAssignee(before.id, t.title, t.assigneeId, me);
  revalidatePath(`/team/tasks/${before.id}`);
  revalidatePath('/team/tasks');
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
  if (task.assignee_id) return fail(`${task.assignee_name ?? 'Someone'} already has this one.`);
  await updateTask(task.id, {
    title: task.title, description: task.description, status: task.status === 'backlog' ? 'todo' : task.status,
    priority: task.priority, assigneeId: me.id, clientId: task.client_id, requestId: task.request_id,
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
