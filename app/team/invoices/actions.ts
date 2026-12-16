'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireAdmin, requireStaff } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { sendMail } from '@/lib/email';
import { fail, intOrNull, success, type FormState } from '@/lib/forms';
import {
  MAX_ITEMS, balance, createInvoice, deleteDraft, getInvoice, markSent, recordPayment, updateDraft, voidInvoice, type BillTo, type ItemInput,
} from '@/lib/invoices';
import { emailInvoice } from '@/lib/invoice-delivery';
import { SETTING_DEFAULTS, getSettings, saveSettings, type SettingKey } from '@/lib/settings';

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').replace(/[,\s₦]|NGN/gi, '');
  return s === '' ? null : /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
};
const money = (n: number) => n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Who the invoice is for: a client chosen from the list, or, with "oneoff", a customer who isn't in Hub, typed in.
 * Returns the bill-to, or a message about what's missing.
 */
async function readBillTo(form: FormData): Promise<BillTo | string> {
  const choice = String(form.get('clientId') ?? '');
  if (choice !== 'oneoff') {
    const clientId = /^\d+$/.test(choice) ? Number(choice) : 0;
    return clientId && (await getClient(clientId)) ? { clientId } : 'Choose who the invoice is for.';
  }
  const name = String(form.get('billName') ?? '').trim().replace(/\s+/g, ' ');
  const email = String(form.get('billEmail') ?? '').trim().toLowerCase();
  const address = String(form.get('billAddress') ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
  if (!name) return 'Enter the name of the person or business the invoice is for.';
  if (name.length > 160) return 'Keep the name under 160 characters.';
  if (email && !z.email().safeParse(email).success) return 'That email address doesn’t look right.';
  if (address.length > 500 || address.split('\n').length > 6) return 'Keep the address to 6 lines.';
  return { clientId: null, name, email: email || null, address: address || null };
}

/** Creates an invoice, or saves changes to a draft (when the form has an id). Opens the invoice afterwards. */
export async function saveInvoice(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const id = intOrNull(form, 'id');
  const billTo = await readBillTo(form);
  if (typeof billTo === 'string') return fail(billTo);
  const issuedOn = String(form.get('issuedOn') ?? ''), dueOn = String(form.get('dueOn') ?? '');
  if (!isDay(issuedOn) || !isDay(dueOn)) return fail('Pick the invoice date and the due date.');
  if (Date.parse(dueOn) < Date.parse(issuedOn)) return fail('The due date cannot be before the invoice date.');

  const items: ItemInput[] = [];
  for (let i = 0; i < MAX_ITEMS; i++) {
    const description = String(form.get(`desc_${i}`) ?? '').trim();
    const qty = num(form.get(`qty_${i}`)), rate = num(form.get(`rate_${i}`));
    if (!description && qty == null && rate == null) continue;
    if (!description) return fail(`Line ${i + 1}: describe the item.`);
    if (description.length > 500) return fail(`Line ${i + 1}: keep the description under 500 characters.`);
    if (qty == null || Number.isNaN(qty) || qty <= 0 || qty > 100000) return fail(`Line ${i + 1}: enter a quantity, e.g. 1.`);
    if (rate == null || Number.isNaN(rate) || rate < 0 || rate > 1e11) return fail(`Line ${i + 1}: enter the rate as a number, e.g. 3500000.`);
    items.push({ description, qty, rate });
  }
  if (!items.length) return fail('Add at least one line item.');

  const text = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max) || null;
  const input = {
    billTo, issuedOn, dueOn, terms: text('terms', 60) ?? 'Due on Receipt',
    notes: text('notes', 3000), conditions: text('conditions', 3000), items,
  };
  let saved = id;
  try {
    if (id) {
      if (!(await updateDraft(id, input))) return fail('Only drafts can be edited. Void it and create a new invoice instead.');
    } else {
      saved = (await createInvoice(input, me.id)).id;
    }
  } catch (e) {
    console.error('save invoice failed', e);
    return fail(e instanceof Error && e.message.includes('invoice number') ? e.message : 'Could not save. Please try again.');
  }
  revalidatePath('/team/invoices');
  redirect(`/team/invoices/${saved}?saved=1`);
}

/** Marks a draft as sent and emails the client's portal users (and the client's contact email). */
export async function sendInvoice(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const inv = await getInvoice(Number(form.get('id')));
  if (!inv) return fail('That invoice no longer exists.');
  if (!(await markSent(inv.id))) return fail('Only drafts can be sent.');
  const to = await emailInvoice(inv, me);
  revalidatePath(`/team/invoices/${inv.id}`);
  revalidatePath('/team/invoices');
  if (inv.client_id == null) {
    return success(to.length ? `Sent. ${to[0]} will get an email from you with the PDF (you get a copy).`
      : `Marked as sent. There's no email address on it, so download the PDF and send it to ${inv.client_name} yourself.`);
  }
  return success(to.length ? `Sent. ${to.length === 1 ? to[0] : `${to.length} people at ${inv.client_name}`} will get an email from you with the PDF (you get a copy), and it's in their portal.`
    : `Marked as sent and added to ${inv.client_name}'s portal. Nobody there has an email on file, so share the PDF yourself.`);
}

export async function payInvoice(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await requireStaff();
  const inv = await getInvoice(Number(form.get('id')));
  if (!inv) return fail('That invoice no longer exists.');
  const amount = num(form.get('amount'));
  if (amount == null || Number.isNaN(amount) || amount <= 0) return fail('Enter the amount received.');
  if (amount > balance(inv) + 0.001) return fail(`That's more than the balance due (${inv.currency} ${money(balance(inv))}).`);
  const paidOn = String(form.get('paidOn') ?? '');
  if (!isDay(paidOn)) return fail('Pick the date it was paid.');
  const note = String(form.get('note') ?? '').trim().slice(0, 200) || null;
  const r = await recordPayment(inv.id, { amount, paidOn, note }, me.id);
  if (r === 'refused') return fail('Payments can only be recorded on sent invoices.');
  revalidatePath(`/team/invoices/${inv.id}`);
  revalidatePath('/team/invoices');
  revalidatePath('/team');
  return success(r === 'paid' ? `Paid in full. ${inv.number} is now marked Paid.` : `Recorded ${inv.currency} ${money(amount)}. Balance due: ${inv.currency} ${money(balance(inv) - amount)}.`);
}

export async function manageInvoice(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff();
  const inv = await getInvoice(Number(form.get('id')));
  if (!inv) return fail('That invoice no longer exists.');
  switch (String(form.get('op'))) {
    case 'void':
      if (!(await voidInvoice(inv.id))) return fail('Only unpaid invoices can be voided.');
      revalidatePath(`/team/invoices/${inv.id}`);
      revalidatePath('/team/invoices');
      return success(`${inv.number} is void. It no longer counts as owed.`);
    case 'delete':
      if (!(await deleteDraft(inv.id))) return fail('Only drafts can be deleted. Void a sent invoice instead.');
      revalidatePath('/team/invoices');
      redirect('/team/invoices?deleted=1');
    // eslint-disable-next-line no-fallthrough -- redirect() never returns
    default:
      return fail('Unknown change.');
  }
}

/** Admins only: business details printed on invoices and the next invoice number. */
export async function saveSettingsAction(_prev: FormState, form: FormData): Promise<FormState> {
  await requireAdmin();
  const values: Partial<Record<SettingKey, string>> = {};
  for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
    const v = form.get(key);
    if (v == null) continue;
    values[key] = String(v).trim().slice(0, 3000);
  }
  // Checkboxes send nothing when unticked, so the form marks that the switch was on the page.
  if (form.has('has_time_tracking')) values.time_tracking = form.get('time_tracking') === 'on' ? 'on' : 'off';
  if (values.invoice_next !== undefined && !/^\d{1,9}$/.test(values.invoice_next)) return fail('The next invoice number must be a whole number, e.g. 117.');
  if (values.reply_within_hours !== undefined && !/^\d{1,3}$/.test(values.reply_within_hours)) return fail('"Reply within" must be a number of hours, e.g. 24.');
  if (values.reply_within_hours !== undefined) values.reply_within_hours = String(Math.min(720, Math.max(1, Number(values.reply_within_hours))));
  if (values.invoice_prefix !== undefined && !/^[\w\-/]{0,12}$/.test(values.invoice_prefix)) return fail('Keep the prefix short, e.g. INV-.');
  await saveSettings(values);
  revalidatePath('/team', 'layout');
  return success('Settings saved.');
}
