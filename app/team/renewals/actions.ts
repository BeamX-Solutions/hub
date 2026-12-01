'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireStaff } from '@/lib/auth';
import { getClient, getProject } from '@/lib/clients';
import { fmtDayYear } from '@/lib/format';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import { KINDS, createRenewal, deleteRenewal, getRenewal, markRenewed, setStopped, updateRenewal } from '@/lib/renewals';
import { firstError, v } from '@/lib/validation';

const date = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the expiry date.')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Pick a valid date.');

const fields = z.object({
  kind: z.enum(KINDS, { message: 'Choose what kind of renewal this is.' }),
  name: z.string().trim().min(1, 'Name it, e.g. "acmeltd.ng".').max(160, 'Keep the name under 160 characters.'),
  provider: v.optionalText(120),
  expiresOn: date,
  cost: z.string().trim().transform((s) => s.replace(/[,\s₦$]/g, ''))
    .refine((s) => s === '' || (/^\d+(\.\d{1,2})?$/.test(s) && Number(s) < 1e10), 'Enter the cost as a number, e.g. 15000.')
    .transform((s) => (s === '' ? null : Number(s))),
  currency: z.enum(['NGN', 'USD', 'GBP', 'EUR'], { message: 'Choose a currency.' }),
  notes: v.optionalText(2000),
});

const revalidate = (clientId: number | null) => {
  revalidatePath('/team/renewals');
  revalidatePath('/team');
  if (clientId) revalidatePath(`/team/clients/${clientId}`);
};

/** Adds a renewal, or saves changes to one (when the form has an id). */
export async function saveRenewal(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  if (id && !(await getRenewal(id))) return fail('That renewal no longer exists.');
  const parsed = fields.safeParse({
    kind: form.get('kind'), name: form.get('name'), provider: form.get('provider'), expiresOn: form.get('expiresOn'),
    cost: form.get('cost') ?? '', currency: form.get('currency') ?? 'NGN', notes: form.get('notes'),
  });
  if (!parsed.success) return fail(firstError(parsed.error));

  const clientId = intOrNull(form, 'clientId');
  if (clientId && !(await getClient(clientId))) return fail('That client no longer exists.');
  const projectId = intOrNull(form, 'projectId');
  if (projectId) {
    const p = await getProject(projectId);
    if (!p || p.client_id !== clientId) return fail('That project belongs to a different client. Pick the client first.');
  }
  const d = parsed.data;
  const input = {
    clientId, projectId, kind: d.kind, name: d.name, provider: d.provider, expiresOn: d.expiresOn,
    autoRenew: form.get('autoRenew') === 'on', cost: d.cost, currency: d.currency, notes: d.notes,
    visibleToClient: !!clientId && form.get('visibleToClient') === 'on',
  };
  let savedId = id;
  try {
    if (id) await updateRenewal(id, input);
    else savedId = await createRenewal(input, me.id);
  } catch (e) {
    console.error('save renewal failed', e);
    return fail('Could not save. Please try again.');
  }
  revalidate(clientId);
  redirect(`/team/renewals/${savedId}?saved=1`);
}

/** "Mark renewed": moves the expiry date on (a year by default). */
export async function renewNow(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getRenewal(Number(form.get('id')));
  if (!r) return fail('That renewal no longer exists.');
  const parsed = date.safeParse(form.get('newExpiry'));
  if (!parsed.success) return fail(firstError(parsed.error));
  if (Date.parse(parsed.data) <= Date.parse(r.expires_on.toISOString().slice(0, 10))) {
    return fail('The new expiry date must be after the current one.');
  }
  await markRenewed(r, parsed.data, me.id);
  revalidate(r.client_id);
  revalidatePath(`/team/renewals/${r.id}`);
  return success(`${r.name} renewed until ${fmtDayYear(parsed.data)}.${r.client_id && r.visible_to_client ? ' It\'s in the client\'s work log.' : ''}`);
}

/** Stop tracking, resume, or (admins only) delete. */
export async function manageRenewal(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const r = await getRenewal(Number(form.get('id')));
  if (!r) return fail('That renewal no longer exists.');
  switch (String(form.get('op'))) {
    case 'stop':
      await setStopped(r.id, true);
      break;
    case 'resume':
      await setStopped(r.id, false);
      break;
    case 'delete':
      if (!me.isAdmin) return fail('Only admins can delete. Stop tracking it instead.');
      await deleteRenewal(r.id);
      revalidate(r.client_id);
      redirect('/team/renewals?deleted=1');
    // eslint-disable-next-line no-fallthrough -- redirect() never returns
    default:
      return fail('Unknown change.');
  }
  revalidate(r.client_id);
  revalidatePath(`/team/renewals/${r.id}`);
  return success(r.stopped_at ? `Tracking ${r.name} again.` : `No longer tracking ${r.name}. Find it under "Stopped".`);
}
