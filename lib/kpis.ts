import 'server-only';
import { db } from './db';
import { fmtMoney } from './format';
import { shiftMonth } from './reports';
import { replyWithinHours } from './settings';
import { monthWindow, uptimeFor } from './uptime';

// The KPI page's own numbers (step 1 of the KPI plan): what Hub can count without anyone typing anything in.
// Months and weeks are Lagos time. Money is kept per currency, never added across currencies.
// Not server actions: the page checks the session.

export type Money = { currency: string; amount: number }[];

export type MonthKpis = {
  month: string;
  /** Payments recorded with a payment date in the month (void invoices left out). */
  collected: Money; payments: number;
  /** Invoices issued in the month that were sent (or are paid). */
  invoiced: Money; invoicesIssued: number;
  /** Clients added to Hub in the month, and how many of those came from BeamX Lens. */
  newClients: number; newFromLens: number;
  /** Clients with a payment in the three months up to the end of the month. */
  payingClients: number;
  /** Requests clients opened in the month, and their first public reply from the team. */
  requests: number; replied: number; medianReplyHours: number | null;
  /** Replied within the "reply within" setting, out of those replied or already past it unanswered. */
  replyTargetHours: number; withinTarget: number; targetDue: number;
  /** Average uptime of client sites over the month, the lowest one, and outages that touched the month. */
  uptime: number | null; sites: number; worstSite: { name: string; pct: number } | null; outages: number;
  /** Client-project milestones due in the month: finished by their target date, and late (finished after, or overdue). */
  milestonesDue: number; milestonesOnTime: number; milestonesLate: number;
};

export type NowKpis = {
  activeClients: number; pausedClients: number;
  outstanding: Money; outstandingCount: number; overdue: Money; overdueCount: number;
  newClientsThisWeek: number; newClientsLastWeek: number;
};

/** Amounts on one line, one per currency ("₦120,000 + US$200"); none is ₦0. */
export const fmtAmounts = (m: Money) => (m.length ? m.map((x) => fmtMoney(x.amount, x.currency)).join(' + ') : fmtMoney(0));

const money = (rows: { currency: string; amount: number }[]): Money => rows.map((r) => ({ currency: r.currency, amount: Number(r.amount) }));

export async function monthKpis(month: string): Promise<MonthKpis> {
  const sql = db();
  const first = `${month}-01`, next = `${shiftMonth(month, 1)}-01`, payingFrom = `${shiftMonth(month, -2)}-01`;
  const w = monthWindow(month);
  const hours = await replyWithinHours();
  const [collected, invoiced, [clients], [paying], [reqs], [ms], sites] = await Promise.all([
    sql<{ currency: string; amount: number; n: number }[]>`
      select i.currency, sum(p.amount)::float as amount, count(*)::int as n
      from invoice_payments p join invoices i on i.id = p.invoice_id
      where p.paid_on >= ${first} and p.paid_on < ${next} and i.status <> 'void'
      group by i.currency order by i.currency`,
    sql<{ currency: string; amount: number; n: number }[]>`
      select currency, sum(total)::float as amount, count(*)::int as n
      from invoices where status in ('sent', 'paid') and issued_on >= ${first} and issued_on < ${next}
      group by currency order by currency`,
    sql<{ n: number; lens: number }[]>`
      select count(*)::int as n, count(lens_user_id)::int as lens
      from clients where created_at >= ${w.from} and created_at < ${w.to}`,
    sql<{ n: number }[]>`
      select count(distinct i.client_id)::int as n
      from invoice_payments p join invoices i on i.id = p.invoice_id
      where i.client_id is not null and i.status <> 'void' and p.paid_on >= ${payingFrom} and p.paid_on < ${next}`,
    // Only requests a client opened (not ones the team logged for them); a reply is a public comment from staff.
    sql<{ requests: number; replied: number; median_s: number | null; within: number; due: number }[]>`
      with rq as (
        select r.created_at,
          (select min(rc.created_at) from request_comments rc join users su on su.id = rc.author_id
            where rc.request_id = r.id and not rc.internal and su.kind = 'staff') as replied_at
        from requests r join users u on u.id = r.created_by
        where u.kind = 'client' and r.created_at >= ${w.from} and r.created_at < ${w.to}
      )
      select count(*)::int as requests, count(replied_at)::int as replied,
        (percentile_cont(0.5) within group (order by extract(epoch from replied_at - created_at))
          filter (where replied_at is not null))::float as median_s,
        count(*) filter (where replied_at - created_at <= make_interval(hours => ${hours}::int))::int as within,
        count(*) filter (where replied_at is not null or now() - created_at > make_interval(hours => ${hours}::int))::int as due
      from rq`,
    sql<{ due: number; on_time: number; late: number }[]>`
      select count(*)::int as due,
        count(*) filter (where m.completed_at is not null and (m.completed_at at time zone 'Africa/Lagos')::date <= m.due_on)::int as on_time,
        count(*) filter (where (m.completed_at is not null and (m.completed_at at time zone 'Africa/Lagos')::date > m.due_on)
          or (m.completed_at is null and m.due_on < (now() at time zone 'Africa/Lagos')::date))::int as late
      from milestones m join projects p on p.id = m.project_id
      where p.client_id is not null and m.due_on >= ${first} and m.due_on < ${next}`,
    sql<{ id: number; name: string }[]>`
      select id, name from monitors where client_id is not null and paused_at is null and created_at < ${w.to}`,
  ]);

  const up = await uptimeFor(sites.map((s) => s.id), w);
  const measured = sites.flatMap((s) => { const pct = up.get(s.id)?.pct; return pct == null ? [] : [{ name: s.name, pct }]; });
  const worst = measured.reduce<{ name: string; pct: number } | null>((a, b) => (!a || b.pct < a.pct ? b : a), null);

  return {
    month,
    collected: money(collected), payments: collected.reduce((n, r) => n + r.n, 0),
    invoiced: money(invoiced), invoicesIssued: invoiced.reduce((n, r) => n + r.n, 0),
    newClients: clients.n, newFromLens: clients.lens,
    payingClients: paying.n,
    requests: reqs.requests, replied: reqs.replied, medianReplyHours: reqs.median_s == null ? null : reqs.median_s / 3600,
    replyTargetHours: hours, withinTarget: reqs.within, targetDue: reqs.due,
    uptime: measured.length ? measured.reduce((n, s) => n + s.pct, 0) / measured.length : null,
    sites: measured.length, worstSite: measured.length > 1 ? worst : null,
    outages: [...up.values()].reduce((n, r) => n + r.outages, 0),
    milestonesDue: ms.due, milestonesOnTime: ms.on_time, milestonesLate: ms.late,
  };
}

/** Numbers that are about today rather than a month: clients on the books, money owed, this week's new clients. */
export async function nowKpis(): Promise<NowKpis> {
  const sql = db();
  const today = sql`(now() at time zone 'Africa/Lagos')::date`;
  const monday = sql`date_trunc('week', now() at time zone 'Africa/Lagos')`;
  const [[clients], owed, [weeks]] = await Promise.all([
    sql<{ active: number; paused: number }[]>`
      select count(*) filter (where status = 'active')::int as active, count(*) filter (where status = 'paused')::int as paused from clients`,
    sql<{ currency: string; owed: number; n: number; overdue: number; overdue_n: number }[]>`
      select currency, sum(total - amount_paid)::float as owed, count(*)::int as n,
        coalesce(sum(total - amount_paid) filter (where due_on < ${today}), 0)::float as overdue,
        count(*) filter (where due_on < ${today})::int as overdue_n
      from invoices where status = 'sent' and total > amount_paid
      group by currency order by currency`,
    sql<{ this_week: number; last_week: number }[]>`
      select count(*) filter (where (created_at at time zone 'Africa/Lagos') >= ${monday})::int as this_week,
        count(*) filter (where (created_at at time zone 'Africa/Lagos') >= ${monday} - interval '7 days'
          and (created_at at time zone 'Africa/Lagos') < ${monday})::int as last_week
      from clients`,
  ]);
  return {
    activeClients: clients.active, pausedClients: clients.paused,
    outstanding: owed.map((r) => ({ currency: r.currency, amount: r.owed })), outstandingCount: owed.reduce((n, r) => n + r.n, 0),
    overdue: owed.filter((r) => r.overdue > 0).map((r) => ({ currency: r.currency, amount: r.overdue })),
    overdueCount: owed.reduce((n, r) => n + r.overdue_n, 0),
    newClientsThisWeek: weeks.this_week, newClientsLastWeek: weeks.last_week,
  };
}
