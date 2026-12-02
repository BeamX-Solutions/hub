'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth';
import { getClient, getProject } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { checkNow, createMonitor, deleteMonitor, fmtDuration, getMonitor, publicTarget, setPaused, updateMonitor } from '@/lib/uptime';
import { firstError, v } from '@/lib/validation';

const fields = z.object({
  name: z.string().trim().min(1, 'Name it, e.g. "Acme website".').max(120, 'Keep the name under 120 characters.'),
  url: z.string().trim().min(1, 'Enter the address to check.').max(500, 'That address is too long.')
    .transform((s) => (/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `https://${s}`)), // add https:// only when no scheme is given
  keyword: v.optionalText(120),
});

const revalidate = (clientId: number | null, id?: number) => {
  revalidatePath('/team/uptime');
  if (id) revalidatePath(`/team/uptime/${id}`);
  if (clientId) revalidatePath(`/team/clients/${clientId}`);
};

/** Adds a site to check, or saves changes to one (when the form has an id). */
export async function saveMonitor(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const existing = id ? await getMonitor(id) : null;
  if (id && !existing) return fail('That site is no longer monitored.');
  const parsed = fields.safeParse({ name: form.get('name'), url: form.get('url'), keyword: form.get('keyword') ?? '' });
  if (!parsed.success) return fail(firstError(parsed.error));
  const blocked = publicTarget(parsed.data.url);
  if (blocked) return fail(blocked);

  const clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  const projectId = intOrNull(form, 'projectId');
  if (projectId) {
    const p = await getProject(projectId);
    if (!p || p.client_id !== clientId) return fail('That project belongs to a different client. Pick the client first.');
  }
  const input = { clientId, projectId, ...parsed.data, visibleToClient: !!clientId && form.get('visibleToClient') === 'on' };
  let savedId = id;
  try {
    if (id) await updateMonitor(id, input);
    else savedId = await createMonitor(input, me.id);
  } catch (e) {
    console.error('save monitor failed', e);
    return fail('Could not save. Please try again.');
  }
  revalidate(clientId, savedId ?? undefined);
  if (existing?.client_id && existing.client_id !== clientId) revalidatePath(`/team/clients/${existing.client_id}`);
  redirect(`/team/uptime/${savedId}?saved=1`);
}

/** Check now, pause, resume or delete (admins only). */
export async function manageMonitor(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const m = await getMonitor(Number(form.get('id')));
  if (!m) return fail('That site is no longer monitored.');
  const op = String(form.get('op') ?? '');
  if (op === 'check') {
    const r = await checkNow(m.id);
    revalidate(m.client_id, m.id);
    if (m.paused_at) return r.ok ? success(`Up (${r.ms} ms). Monitoring is paused, so this wasn't recorded.`) : fail(`Failed: ${r.error}. Monitoring is paused, so this wasn't recorded.`);
    if (r.event?.kind === 'up') return success(`Back up (${r.ms} ms) after ${fmtDuration(Math.round((Date.now() - new Date(r.event.since).getTime()) / 60000))}. The team has been emailed.`);
    if (r.event?.kind === 'down') return fail(`Down: ${r.error}. The team has been emailed.`);
    return r.ok ? success(`Up. It answered in ${r.ms} ms.`) : fail(`That check failed: ${r.error}. One more failure in a row marks it down.`);
  }
  if (op === 'pause' || op === 'resume') {
    await setPaused(m.id, op === 'pause');
    revalidate(m.client_id, m.id);
    return success(op === 'pause' ? 'Paused. No checks or alerts until you resume it.' : 'Resumed. It will be checked in the next run.');
  }
  if (op === 'delete') {
    if (!me.isAdmin) return fail('Only admins can delete a monitored site.');
    await deleteMonitor(m.id);
    revalidate(m.client_id);
    redirect('/team/uptime?deleted=1');
  }
  return fail('Unknown action.');
}
