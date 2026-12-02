'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { FREQUENCIES, LEAD_OPTIONS, createDueTasks, createSchedule, deleteSchedule, getSchedule, setSchedulePaused, updateSchedule } from '@/lib/recurring';
import { getUser } from '@/lib/users';
import { firstError, v } from '@/lib/validation';

const fields = z.object({
  title: v.title,
  description: v.body,
  priority: v.priority,
  frequency: z.enum(FREQUENCIES, { message: 'Choose how often it repeats.' }),
  nextDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the next due date.').refine((s) => !Number.isNaN(Date.parse(s)), 'Pick a valid date.'),
  leadDays: z.coerce.number().refine((n) => (LEAD_OPTIONS as readonly number[]).includes(n), 'Choose when the task should appear.'),
});

const revalidate = (id?: number) => {
  revalidatePath('/team/tasks', 'layout');
  if (id) revalidatePath(`/team/tasks/recurring/${id}`);
};

/** Adds a recurring task, or saves changes (when the form has an id). A task due soon is created straight away. */
export async function saveSchedule(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const existing = id ? await getSchedule(id) : null;
  if (id && !existing) return fail('That recurring task no longer exists.');
  const parsed = fields.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fail(firstError(parsed.error));
  const assigneeId = intOrNull(form, 'assigneeId');
  if (assigneeId && assigneeId !== existing?.assignee_id) {
    const a = await getUser(assigneeId);
    if (!a || a.kind !== 'staff' || !a.active) return fail('Choose an active team member to assign it to.');
  }
  const clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  const input = { ...parsed.data, assigneeId, clientId, showToClient: !!clientId && form.get('showToClient') === 'on' };

  let savedId = id;
  if (id) await updateSchedule(id, input);
  else savedId = await createSchedule(input, me.id);
  const { created } = await createDueTasks(savedId!);
  revalidate(savedId!);
  redirect(`/team/tasks/recurring/${savedId}?saved=${created.length ? 'task' : '1'}`);
}

/** Pause, resume or delete. Deleting keeps the tasks it already made. */
export async function manageSchedule(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const s = await getSchedule(Number(form.get('id')));
  if (!s) return fail('That recurring task no longer exists.');
  const op = String(form.get('op') ?? '');
  if (op === 'pause' || op === 'resume') {
    await setSchedulePaused(s.id, op === 'pause');
    if (op === 'resume') await createDueTasks(s.id);
    revalidate(s.id);
    return success(op === 'pause' ? 'Paused. No new tasks until you resume it.' : 'Resumed.');
  }
  if (op === 'delete') {
    await deleteSchedule(s.id);
    revalidate();
    redirect('/team/tasks/recurring?deleted=1');
  }
  return fail('Unknown action.');
}
