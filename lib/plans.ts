import 'server-only';
import { db } from './db';
import { sendMail } from './email';
import { emailInvoice } from './invoice-delivery';
import { createInvoice, getInvoice, markSent } from './invoices';
import { staffEmails } from './notify';
import { getSettings } from './settings';
import { fmtDayYear, todayISO } from './format';

// Maintenance plans: recurring invoices (invoice_plans). The daily cron calls createDueInvoices(). Each plan makes
// at most one invoice per period (a unique index on invoices.plan_id + plan_period). Not server actions: callers
// check the session first.

export const PLAN_FREQUENCIES = ['monthly', 'quarterly', 'yearly'] as const;
export type PlanFrequency = (typeof PLAN_FREQUENCIES)[number];
export const planFrequencyLabel: Record<PlanFrequency, string> = { monthly: 'Every month', quarterly: 'Every 3 months', yearly: 'Every year' };
export const perLabel: Record<PlanFrequency, string> = { monthly: 'a month', quarterly: 'a quarter', yearly: 'a year' };
export const DUE_OPTIONS = [0, 7, 14, 30] as const;
export const termsFor = (dueDays: number) => (dueDays === 0 ? 'Due on Receipt' : `Net ${dueDays}`);
export const MAX_PLAN_ITEMS = 8;

export type Plan = {
  id: number; client_id: number; client_name: string; name: string; includes: string | null; frequency: PlanFrequency;
  anchor_day: number; next_issue: Date; due_days: number; auto_send: boolean; visible_to_client: boolean; notes: string | null;
  paused_at: Date | null; created_at: Date; total: string;
};
export type PlanItem = { position: number; description: string; qty: string; rate: string };

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const dayStr = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const plusDays = (day: string, n: number) => { const [y, m, d] = day.split('-').map(Number); return iso(Date.UTC(y, m - 1, d + n)); };
const monthsOf = (f: PlanFrequency) => (f === 'monthly' ? 1 : f === 'quarterly' ? 3 : 12);

/** The issue date after `day`, keeping to anchor_day (or the month's last day when it is shorter). */
export function nextIssue(day: string, f: PlanFrequency, anchor: number): string {
  const [y, m] = day.split('-').map(Number);
  const months = monthsOf(f);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + months, Math.min(anchor, last)));
}

/** "December 2026", or "December 2026 – February 2027" for a quarter, starting at the issue date's month. */
export function periodLabel(day: string, f: PlanFrequency): string {
  const [y, m] = day.split('-').map(Number);
  const label = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const months = monthsOf(f);
  return months === 1 ? label(y, m - 1) : `${label(y, m - 1)} – ${label(y, m - 1 + months - 1)}`;
}

const SELECT = `select p.*, c.name as client_name,
    coalesce((select sum(round(i.qty * i.rate, 2)) from invoice_plan_items i where i.plan_id = p.id), 0)::numeric(14,2)::text as total
  from invoice_plans p join clients c on c.id = p.client_id`;

export async function listPlans(f: { clientId?: number } = {}): Promise<Plan[]> {
  const sql = db();
  return sql<Plan[]>`${sql.unsafe(SELECT)} ${f.clientId ? sql`where p.client_id = ${f.clientId}` : sql``}
    order by p.paused_at is not null, lower(c.name), lower(p.name)`;
}

export async function getPlan(id: number): Promise<Plan | null> {
  const sql = db();
  const [row] = await sql<Plan[]>`${sql.unsafe(SELECT)} where p.id = ${id}`;
  return row ?? null;
}

/** The client's active plans, for their portal. Scoped to the client in the query. */
export async function plansForClient(clientId: number): Promise<Plan[]> {
  const sql = db();
  return sql<Plan[]>`${sql.unsafe(SELECT)} where p.client_id = ${clientId} and p.visible_to_client and p.paused_at is null order by lower(p.name)`;
}

export async function planItems(planId: number): Promise<PlanItem[]> {
  return db()<PlanItem[]>`select position, description, qty, rate from invoice_plan_items where plan_id = ${planId} order by position`;
}

export async function invoicesFromPlan(planId: number, limit = 12) {
  return db()<{ id: number; number: string; status: string; issued_on: Date; total: string }[]>`
    select id, number, status, issued_on, total from invoices where plan_id = ${planId} order by issued_on desc, id desc limit ${limit}`;
}

export type PlanInput = {
  clientId: number; name: string; includes: string | null; frequency: PlanFrequency; nextIssue: string; dueDays: number;
  autoSend: boolean; visibleToClient: boolean; notes: string | null; items: { description: string; qty: number; rate: number }[];
};

async function writeItems(sql: ReturnType<typeof db>, planId: number, items: PlanInput['items']) {
  await sql`delete from invoice_plan_items where plan_id = ${planId}`;
  if (items.length) {
    await sql`insert into invoice_plan_items ${sql(items.map((it, i) => ({ plan_id: planId, position: i + 1, description: it.description, qty: it.qty, rate: it.rate })))}`;
  }
}

export async function createPlan(p: PlanInput, userId: number): Promise<number> {
  return db().begin(async (sql) => {
    const [row] = await sql`
      insert into invoice_plans (client_id, name, includes, frequency, anchor_day, next_issue, due_days, auto_send, visible_to_client, notes, created_by)
      values (${p.clientId}, ${p.name}, ${p.includes}, ${p.frequency}, ${Number(p.nextIssue.slice(8, 10))}, ${p.nextIssue}, ${p.dueDays},
              ${p.autoSend}, ${p.visibleToClient}, ${p.notes}, ${userId}) returning id`;
    await writeItems(sql as unknown as ReturnType<typeof db>, row.id, p.items);
    return row.id as number;
  });
}

export async function updatePlan(id: number, p: PlanInput) {
  await db().begin(async (sql) => {
    await sql`update invoice_plans set client_id = ${p.clientId}, name = ${p.name}, includes = ${p.includes}, frequency = ${p.frequency},
      anchor_day = ${Number(p.nextIssue.slice(8, 10))}, next_issue = ${p.nextIssue}, due_days = ${p.dueDays}, auto_send = ${p.autoSend},
      visible_to_client = ${p.visibleToClient}, notes = ${p.notes}, updated_at = now() where id = ${id}`;
    await writeItems(sql as unknown as ReturnType<typeof db>, id, p.items);
  });
}

export async function setPlanPaused(id: number, paused: boolean) {
  await db()`update invoice_plans set paused_at = ${paused ? new Date() : null}, updated_at = now() where id = ${id}`;
}

export async function deletePlan(id: number) {
  await db()`delete from invoice_plans where id = ${id}`; // invoices it made stay, with plan_id cleared
}

/**
 * Creates this period's invoice for every active plan whose issue date has come, then moves next_issue past today
 * (missed periods make one invoice, not several). The plan's row is claimed by moving next_issue first, so two runs
 * at once can't both bill it.
 */
export async function createDueInvoices(onlyId?: number): Promise<{ created: string[] }> {
  const today = todayISO();
  const sql = db();
  const due = await sql<Plan[]>`${sql.unsafe(SELECT)} where p.paused_at is null and p.next_issue <= ${today}::date ${onlyId ? sql`and p.id = ${onlyId}` : sql``}`;
  const created: string[] = [];
  const settings = await getSettings();
  for (const plan of due) {
    const issue = dayStr(plan.next_issue);
    let next = issue;
    do next = nextIssue(next, plan.frequency, plan.anchor_day); while (next <= today);
    const claimed = await sql`update invoice_plans set next_issue = ${next}, updated_at = now()
      where id = ${plan.id} and next_issue = ${issue} and paused_at is null returning id`;
    if (!claimed.length) continue;
    const [already] = await sql`select id from invoices where plan_id = ${plan.id} and plan_period = ${issue}`;
    if (already) continue;
    const items = await planItems(plan.id);
    if (!items.length) continue;
    const period = periodLabel(issue, plan.frequency);
    const { id, number } = await createInvoice({
      billTo: { clientId: plan.client_id }, issuedOn: issue, dueOn: plusDays(issue, plan.due_days), terms: termsFor(plan.due_days),
      notes: plan.notes ?? (settings.invoice_notes || null), conditions: settings.invoice_conditions || null,
      items: items.map((it) => ({ description: it.description.replaceAll('{period}', period), qty: Number(it.qty), rate: Number(it.rate) })),
    }, null);
    await sql`update invoices set plan_id = ${plan.id}, plan_period = ${issue} where id = ${id}`;
    created.push(`${number} ${plan.client_name}`);

    if (plan.auto_send && (await markSent(id))) {
      const inv = await getInvoice(id);
      if (inv) await emailInvoice(inv);
    } else {
      await sendMail({
        to: await staffEmails(),
        subject: `[BeamX Hub] Draft invoice ready: ${number} for ${plan.client_name}`,
        heading: `${number} is ready to check`,
        lines: [`The "${plan.name}" plan made a draft invoice for ${plan.client_name} (${period}), dated ${fmtDayYear(issue)}.`, 'Check it and send it from Hub.'],
        action: { label: 'Open the invoice', path: `/team/invoices/${id}` },
      });
    }
  }
  return { created };
}
