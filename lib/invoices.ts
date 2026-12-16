import 'server-only';
import { db } from './db';
import { claimInvoiceNumber } from './settings';

// Invoices: fixed-price line items, numbered INV-117 onwards. Not server actions: callers check the session first.
// Clients only ever see sent or paid invoices of their own company (getInvoiceForClient / listInvoices({ clientView })).
// An invoice is for a client in Hub, or one-off: no client, with the name, email and address on the invoice itself
// (bill_name / bill_email / bill_address). client_name and client_email hold whichever applies.

/** Line items per invoice (the form shows this many rows). */
export const MAX_ITEMS = 12;

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'void';
/** What people see: a sent invoice past its due date with money still owed shows as Overdue. */
export type DisplayStatus = InvoiceStatus | 'overdue' | 'part_paid';

export type Invoice = {
  id: number;
  number: string;
  /** null for a one-off invoice (someone who isn't a client in Hub). */
  client_id: number | null;
  client_name: string;
  client_email: string | null;
  /** One-off invoices only: their postal address, printed under the name. */
  bill_address: string | null;
  status: InvoiceStatus;
  issued_on: Date;
  due_on: Date;
  terms: string;
  notes: string | null;
  conditions: string | null;
  subtotal: string;
  total: string;
  amount_paid: string;
  currency: string;
  created_at: Date;
  sent_at: Date | null;
  paid_at: Date | null;
  overdue: boolean;
  plan_id: number | null;
  plan_name: string | null;
};
export type InvoiceItem = { id: number; position: number; description: string; qty: string; rate: string; amount: string };
export type Payment = { id: number; amount: string; paid_on: Date; note: string | null; recorded_by_name: string | null; created_at: Date };

export const balance = (i: Pick<Invoice, 'total' | 'amount_paid'>) => Math.round((Number(i.total) - Number(i.amount_paid)) * 100) / 100;
export function displayStatus(i: Invoice): DisplayStatus {
  if (i.status !== 'sent') return i.status;
  if (i.overdue) return 'overdue';
  return Number(i.amount_paid) > 0 ? 'part_paid' : 'sent';
}
export const statusLabel: Record<DisplayStatus, string> = {
  draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void', overdue: 'Overdue', part_paid: 'Part paid',
};
export const statusTone: Record<DisplayStatus, string> = {
  draft: 'grey', sent: 'blue', paid: 'green', void: 'grey', overdue: 'red', part_paid: 'amber',
};

const today = (sql: ReturnType<typeof db>) => sql`(now() at time zone 'Africa/Lagos')::date`;
const select = (sql: ReturnType<typeof db>) => sql`
  select i.*, coalesce(c.name, i.bill_name) as client_name,
         case when i.client_id is null then i.bill_email else c.contact_email end as client_email,
         pl.name as plan_name, (i.status = 'sent' and i.due_on < ${today(sql)} and i.total > i.amount_paid) as overdue
  from invoices i left join clients c on c.id = i.client_id left join invoice_plans pl on pl.id = i.plan_id`;

export async function listInvoices(f: { clientId?: number | null; status?: InvoiceStatus | 'unpaid' | null; clientView?: boolean } = {}): Promise<Invoice[]> {
  const sql = db();
  return sql<Invoice[]>`${select(sql)}
    where true
      ${f.clientId ? sql`and i.client_id = ${f.clientId}` : sql``}
      ${f.status === 'unpaid' ? sql`and i.status = 'sent'` : f.status ? sql`and i.status = ${f.status}` : sql``}
      ${f.clientView ? sql`and i.client_id = ${f.clientId ?? -1} and i.status in ('sent', 'paid')` : sql``}
    order by i.issued_on desc, i.id desc limit 500`;
}

export async function getInvoice(id: number): Promise<Invoice | null> {
  const sql = db();
  const [row] = await sql<Invoice[]>`${select(sql)} where i.id = ${id}`;
  return row ?? null;
}

/** For the client portal: their own company's sent or paid invoices only, enforced in the query. */
export async function getInvoiceForClient(id: number, clientId: number): Promise<Invoice | null> {
  const sql = db();
  const [row] = await sql<Invoice[]>`${select(sql)} where i.id = ${id} and i.client_id = ${clientId} and i.status in ('sent', 'paid')`;
  return row ?? null;
}

export async function invoiceItems(invoiceId: number): Promise<InvoiceItem[]> {
  return db()<InvoiceItem[]>`select id, position, description, qty, rate, amount from invoice_items where invoice_id = ${invoiceId} order by position`;
}

export async function invoicePayments(invoiceId: number): Promise<Payment[]> {
  return db()<Payment[]>`
    select p.id, p.amount, p.paid_on, p.note, u.name as recorded_by_name, p.created_at
    from invoice_payments p left join users u on u.id = p.recorded_by
    where p.invoice_id = ${invoiceId} order by p.paid_on, p.id`;
}

/** Totals owed: sent invoices not fully paid, and the overdue part of that. */
export async function outstanding(): Promise<{ count: number; owed: number; overdueCount: number; overdue: number }> {
  const sql = db();
  const [r] = await sql`
    select count(*)::int as count, coalesce(sum(total - amount_paid), 0)::float as owed,
           count(*) filter (where due_on < ${today(sql)})::int as "overdueCount",
           coalesce(sum(total - amount_paid) filter (where due_on < ${today(sql)}), 0)::float as overdue
    from invoices where status = 'sent' and total > amount_paid`;
  return r as { count: number; owed: number; overdueCount: number; overdue: number };
}

export type ItemInput = { description: string; qty: number; rate: number };
/** Who an invoice is for: a client in Hub, or a one-off customer typed on the invoice. */
export type BillTo = { clientId: number } | { clientId: null; name: string; email: string | null; address: string | null };
export type InvoiceInput = {
  billTo: BillTo; issuedOn: string; dueOn: string; terms: string; notes: string | null; conditions: string | null; items: ItemInput[];
};

const billColumns = (b: BillTo) => b.clientId != null
  ? { client_id: b.clientId, bill_name: null, bill_email: null, bill_address: null }
  : { client_id: null, bill_name: b.name, bill_email: b.email, bill_address: b.address };

const cents = (n: number) => Math.round(n * 100) / 100;
const totals = (items: ItemInput[]) => {
  const lines = items.map((it, i) => ({ ...it, position: i + 1, amount: cents(it.qty * it.rate) }));
  const subtotal = cents(lines.reduce((n, l) => n + l.amount, 0));
  return { lines, subtotal, total: subtotal };
};

async function writeItems(sql: ReturnType<typeof db>, invoiceId: number, lines: ReturnType<typeof totals>['lines']) {
  await sql`delete from invoice_items where invoice_id = ${invoiceId}`;
  if (lines.length) {
    await sql`insert into invoice_items ${sql(lines.map((l) => ({
      invoice_id: invoiceId, position: l.position, description: l.description, qty: l.qty, rate: l.rate, amount: l.amount,
    })))}`;
  }
}

export async function createInvoice(inv: InvoiceInput, userId: number | null): Promise<{ id: number; number: string }> {
  const sql = db();
  const number = await claimInvoiceNumber();
  const { lines, subtotal, total } = totals(inv.items);
  const b = billColumns(inv.billTo);
  const [row] = await sql`
    insert into invoices (number, client_id, bill_name, bill_email, bill_address, issued_on, due_on, terms, notes, conditions, subtotal, total, created_by)
    values (${number}, ${b.client_id}, ${b.bill_name}, ${b.bill_email}, ${b.bill_address}, ${inv.issuedOn}, ${inv.dueOn}, ${inv.terms},
            ${inv.notes}, ${inv.conditions}, ${subtotal}, ${total}, ${userId})
    returning id`;
  await writeItems(sql, row.id, lines);
  return { id: row.id, number };
}

/** Only drafts can be edited; once sent, an invoice is fixed (void it and issue a new one instead). */
export async function updateDraft(id: number, inv: InvoiceInput): Promise<boolean> {
  const sql = db();
  const { lines, subtotal, total } = totals(inv.items);
  const b = billColumns(inv.billTo);
  const rows = await sql`
    update invoices set client_id = ${b.client_id}, bill_name = ${b.bill_name}, bill_email = ${b.bill_email}, bill_address = ${b.bill_address}, issued_on = ${inv.issuedOn}, due_on = ${inv.dueOn}, terms = ${inv.terms},
      notes = ${inv.notes}, conditions = ${inv.conditions}, subtotal = ${subtotal}, total = ${total}, updated_at = now()
    where id = ${id} and status = 'draft' returning id`;
  if (!rows.length) return false;
  await writeItems(sql, id, lines);
  return true;
}

export async function markSent(id: number): Promise<boolean> {
  const rows = await db()`update invoices set status = 'sent', sent_at = coalesce(sent_at, now()), updated_at = now()
                          where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}

/** Adds a payment; the invoice becomes Paid once payments cover the total. */
export async function recordPayment(id: number, p: { amount: number; paidOn: string; note: string | null }, userId: number): Promise<'paid' | 'part' | 'refused'> {
  const sql = db();
  const [inv] = await sql`select status, total, amount_paid from invoices where id = ${id}`;
  if (!inv || inv.status !== 'sent') return 'refused';
  await sql`insert into invoice_payments (invoice_id, amount, paid_on, note, recorded_by) values (${id}, ${p.amount}, ${p.paidOn}, ${p.note}, ${userId})`;
  const [after] = await sql`
    update invoices set amount_paid = amount_paid + ${p.amount}, updated_at = now(),
      status = case when amount_paid + ${p.amount} >= total then 'paid' else status end,
      paid_at = case when amount_paid + ${p.amount} >= total then now() else paid_at end
    where id = ${id} returning status`;
  return after.status === 'paid' ? 'paid' : 'part';
}

export async function voidInvoice(id: number): Promise<boolean> {
  const rows = await db()`update invoices set status = 'void', voided_at = now(), updated_at = now()
                          where id = ${id} and status in ('draft', 'sent') and amount_paid = 0 returning id`;
  return rows.length === 1;
}

/** Deletes a draft. Its number is not reused (the counter only moves forward). */
export async function deleteDraft(id: number): Promise<boolean> {
  const rows = await db()`delete from invoices where id = ${id} and status = 'draft' returning id`;
  return rows.length === 1;
}
