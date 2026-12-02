'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import {
  DUE_OPTIONS, MAX_PLAN_ITEMS, PLAN_FREQUENCIES, createDueInvoices, createPlan, deletePlan, getPlan, setPlanPaused, updatePlan, type PlanFrequency,
} from '@/lib/plans';

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').replace(/[,\s₦]|NGN/gi, '');
  return s === '' ? null : /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
};

const revalidate = (clientIds: (number | null | undefined)[], id?: number) => {
  revalidatePath('/team/invoices', 'layout');
  if (id) revalidatePath(`/team/invoices/plans/${id}`);
  for (const c of new Set(clientIds)) if (c) revalidatePath(`/team/clients/${c}`);
};

/** Adds a plan or saves changes to one. If its first invoice date is today or earlier, the invoice is made now. */
export async function savePlan(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const existing = id ? await getPlan(id) : null;
  if (id && !existing) return fail('That plan no longer exists.');
  const clientId = intOrNull(form, 'clientId');
  if (!clientId || !(await getClient(clientId))) return fail('Choose which client the plan is for.');
  const name = String(form.get('name') ?? '').trim();
  if (name.length < 3 || name.length > 120) return fail('Name the plan, e.g. "Website care plan".');
  const frequency = String(form.get('frequency')) as PlanFrequency;
  if (!PLAN_FREQUENCIES.includes(frequency)) return fail('Choose how often to bill.');
  const nextIssue = String(form.get('nextIssue') ?? '');
  if (!isDay(nextIssue)) return fail('Pick the date of the next invoice.');
  const dueDays = Number(form.get('dueDays'));
  if (!(DUE_OPTIONS as readonly number[]).includes(dueDays)) return fail('Choose when payment is due.');

  const items: { description: string; qty: number; rate: number }[] = [];
  for (let i = 0; i < MAX_PLAN_ITEMS; i++) {
    const description = String(form.get(`desc_${i}`) ?? '').trim();
    const qty = num(form.get(`qty_${i}`)), rate = num(form.get(`rate_${i}`));
    if (!description && qty == null && rate == null) continue;
    if (!description || description.length > 500) return fail(`Line ${i + 1}: describe the item (under 500 characters).`);
    if (qty == null || Number.isNaN(qty) || qty <= 0 || qty > 100000) return fail(`Line ${i + 1}: enter a quantity, e.g. 1.`);
    if (rate == null || Number.isNaN(rate) || rate < 0 || rate > 1e11) return fail(`Line ${i + 1}: enter the price as a number, e.g. 50000.`);
    items.push({ description, qty, rate });
  }
  if (!items.length) return fail('Add at least one line to bill.');

  const text = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max) || null;
  const input = {
    clientId, name, includes: text('includes', 3000), frequency, nextIssue, dueDays, notes: text('notes', 3000), items,
    autoSend: form.get('autoSend') === 'on', visibleToClient: form.get('visibleToClient') === 'on',
  };
  let saved = id;
  if (id) await updatePlan(id, input);
  else saved = await createPlan(input, me.id);
  const { created } = await createDueInvoices(saved!);
  revalidate([clientId, existing?.client_id], saved!);
  redirect(`/team/invoices/plans/${saved}?saved=${created.length ? 'invoice' : '1'}`);
}

/** Pause, resume or delete. Deleting keeps the invoices it already made. */
export async function managePlan(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const p = await getPlan(Number(form.get('id')));
  if (!p) return fail('That plan no longer exists.');
  const op = String(form.get('op') ?? '');
  if (op === 'pause' || op === 'resume') {
    await setPlanPaused(p.id, op === 'pause');
    revalidate([p.client_id], p.id);
    return success(op === 'pause' ? 'Paused. No invoices until you resume it. Check the next invoice date when you do.' : 'Resumed.');
  }
  if (op === 'delete') {
    await deletePlan(p.id);
    revalidate([p.client_id]);
    redirect('/team/invoices/plans?deleted=1');
  }
  return fail('Unknown action.');
}
