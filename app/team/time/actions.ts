'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireStaff, type Session } from '@/lib/auth';
import { getClient, getProject } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { timeTrackingOn } from '@/lib/settings';
import { getTask } from '@/lib/tasks';
import {
  createEntry, deleteEntry, discardTimer, fmtDuration, getEntry, parseDuration, startTimer, stopTimer, updateEntry,
  type EntryInput,
} from '@/lib/time';

/** Reads client / project / task from the form and checks they fit together. A task decides its client. */
async function readLinks(form: FormData): Promise<{ error: string } | Pick<EntryInput, 'clientId' | 'projectId' | 'taskId'>> {
  let clientId = intOrNull(form, 'clientId');
  const taskId = intOrNull(form, 'taskId');
  const projectId = intOrNull(form, 'projectId');
  if (taskId) {
    const t = await getTask(taskId);
    if (!t) return { error: 'That task no longer exists.' };
    if (clientId && t.client_id !== clientId) return { error: `That task belongs to ${t.client_name ?? 'internal work'}. Pick the matching client, or leave the client empty.` };
    clientId = t.client_id;
  }
  if (clientId && !(await getClient(clientId))) return { error: 'That client no longer exists.' };
  if (projectId) {
    const p = await getProject(projectId);
    if (!p || p.client_id !== clientId) return { error: 'That project belongs to a different client.' };
  }
  return { clientId, projectId, taskId };
}

async function readEntry(form: FormData): Promise<{ error: string } | EntryInput> {
  const minutes = parseDuration(String(form.get('duration') ?? ''));
  if (!minutes) return { error: 'Enter how long, e.g. 1h 30m, 1:30, 1.5 or 45m (up to 24 hours).' };
  const workedOn = String(form.get('workedOn') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workedOn) || Number.isNaN(Date.parse(workedOn))) return { error: 'Pick the day you did the work.' };
  if (Date.parse(workedOn) > Date.now() + 2 * 86_400_000) return { error: "That date is in the future." };
  const links = await readLinks(form);
  if ('error' in links) return links;
  const note = String(form.get('note') ?? '').trim().slice(0, 500) || null;
  return { ...links, workedOn, minutes, note, billable: form.get('billable') === 'on' };
}

const refresh = (taskId?: number | null, clientId?: number | null) => {
  revalidatePath('/team/time');
  if (taskId) revalidatePath(`/team/tasks/${taskId}`);
  if (clientId) revalidatePath(`/team/clients/${clientId}`);
};

/** Only the person who logged the time, or an admin, may change it. */
const mayChange = (me: Session, ownerId: number) => me.id === ownerId || me.isAdmin;

export async function logTime(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (!(await timeTrackingOn())) return fail('Time tracking is switched off in Settings.');
  const e = await readEntry(form);
  if ('error' in e) return fail(e.error);
  await createEntry(me.id, e);
  refresh(e.taskId, e.clientId);
  return success(`Logged ${fmtDuration(e.minutes)}.`);
}

export async function saveEntry(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (!(await timeTrackingOn())) return fail('Time tracking is switched off in Settings.');
  const existing = await getEntry(Number(form.get('id')));
  if (!existing) return fail('That entry no longer exists.');
  if (!mayChange(me, existing.user_id)) return fail('Only the person who logged this, or an admin, can change it.');
  const e = await readEntry(form);
  if ('error' in e) return fail(e.error);
  if (!(await updateEntry(existing.id, e))) return fail('This time has been invoiced, so it can no longer be changed.');
  refresh(e.taskId, e.clientId);
  refresh(existing.task_id, existing.client_id);
  redirect(`/team/time?week=${e.workedOn}&saved=1`);
}

export async function removeEntry(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (!(await timeTrackingOn())) return fail('Time tracking is switched off in Settings.');
  const existing = await getEntry(Number(form.get('id')));
  if (!existing) return fail('That entry no longer exists.');
  if (!mayChange(me, existing.user_id)) return fail('Only the person who logged this, or an admin, can delete it.');
  if (!(await deleteEntry(existing.id))) return fail('This time has been invoiced, so it can no longer be deleted.');
  refresh(existing.task_id, existing.client_id);
  redirect('/team/time?deleted=1');
}

export async function timerStart(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (!(await timeTrackingOn())) return fail('Time tracking is switched off in Settings.');
  const links = await readLinks(form);
  if ('error' in links) return fail(links.error);
  const note = String(form.get('note') ?? '').trim().slice(0, 500) || null;
  // Forms with a Billable checkbox send hasBillable; quick "Start timer" buttons don't, and default to billable.
  await startTimer(me.id, { ...links, note, billable: form.has('hasBillable') ? form.get('billable') === 'on' : true });
  refresh(links.taskId, null);
  revalidatePath('/team', 'layout');
  return success('Timer started.');
}

export async function timerStop(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  if (!(await timeTrackingOn())) return fail('Time tracking is switched off in Settings.');
  if (form.get('discard')) {
    await discardTimer(me.id);
    revalidatePath('/team', 'layout');
    return success('Timer discarded. Nothing was logged.');
  }
  const minutes = await stopTimer(me.id);
  revalidatePath('/team', 'layout');
  return minutes == null ? fail('No timer is running.') : success(`Stopped. Logged ${fmtDuration(minutes)}.`);
}
