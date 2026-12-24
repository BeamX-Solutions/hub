import Link from 'next/link';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtHours, fmtMoney } from '@/lib/format';
import { fmtAmounts, monthKpis, nowKpis, type Money } from '@/lib/kpis';
import { monthLabel, shiftMonth, thisMonth } from '@/lib/reports';
import { fmtPct } from '@/lib/uptime';

export const metadata = { title: 'KPIs' };

const short = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });

/** Amounts per currency, naira first. Never added across currencies. */
function Amounts({ m }: { m: Money }) {
  if (!m.length) return <>{fmtMoney(0)}</>;
  const sorted = [...m].sort((a, b) => (a.currency === 'NGN' ? -1 : b.currency === 'NGN' ? 1 : a.currency.localeCompare(b.currency)));
  return <>{sorted.map((x, i) => <div key={x.currency} className={i ? 'small' : undefined}>{fmtMoney(x.amount, x.currency)}</div>)}</>;
}

function Stat({ label, value, children, tone }: { label: string; value: React.ReactNode; children?: React.ReactNode; tone?: 'red' }) {
  return (
    <div className={`card stat${tone ? ` stat--${tone}` : ''}`}>
      <div className="muted">{label}</div>
      <div className="stat__value">{value}</div>
      {children && <div className="small faint" style={{ marginTop: 6 }}>{children}</div>}
    </div>
  );
}

const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : '—');

/**
 * The 2027 KPIs Hub can count by itself: money, new clients, clients on the books and how well we look after them.
 * A month at a time (?month=YYYY-MM), each compared with the month before. Targets, owners and typed numbers come later.
 */
export default async function KpisPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await staffPage();
  const now = thisMonth();
  const asked = (await searchParams).month;
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= now ? asked : now;
  const prev = shiftMonth(month, -1);
  const [m, p, today] = await Promise.all([monthKpis(month), monthKpis(prev), nowKpis()]);
  const name = monthLabel(month), was = short(prev);
  const toDate = month === now ? ' so far' : '';

  return (
    <>
      <PageHead title="KPIs" crumbs={<Link href="/team">Dashboard</Link>} sub={<>What Hub counts by itself for our 2027 KPIs: {name}{toDate}, compared with {monthLabel(prev)}.</>}>
        <Link href={`/team/kpis?month=${prev}`} className="btn btn--ghost">← {short(prev)}</Link>
        {month < now && <Link href={`/team/kpis?month=${shiftMonth(month, 1)}`} className="btn btn--ghost">{short(shiftMonth(month, 1))} →</Link>}
      </PageHead>

      <h2 className="section-title">Revenue <span className="small muted">checked monthly</span></h2>
      <div className="stats">
        <Stat label={`Collected in ${short(month)}${toDate}`} value={<Amounts m={m.collected} />}>
          {m.payments} payment{m.payments === 1 ? '' : 's'} recorded · {was}: {fmtAmounts(p.collected)}
        </Stat>
        <Stat label={`Invoiced in ${short(month)}${toDate}`} value={<Amounts m={m.invoiced} />}>
          {m.invoicesIssued} invoice{m.invoicesIssued === 1 ? '' : 's'} sent · {was}: {fmtAmounts(p.invoiced)}
        </Stat>
        <Stat label="Owed to us now" value={<Amounts m={today.outstanding} />}>
          <Link href="/team/invoices">{today.outstandingCount} unpaid invoice{today.outstandingCount === 1 ? '' : 's'}</Link>
        </Stat>
        <Stat label="Overdue now" value={<Amounts m={today.overdue} />} tone={today.overdueCount ? 'red' : undefined}>
          {today.overdueCount} invoice{today.overdueCount === 1 ? '' : 's'} past their due date
        </Stat>
      </div>

      <h2 className="section-title">Pipeline <span className="small muted">checked weekly</span></h2>
      <div className="stats">
        <Stat label="New clients this week" value={today.newClientsThisWeek}>Last week: {today.newClientsLastWeek}</Stat>
        <Stat label={`New clients in ${short(month)}${toDate}`} value={m.newClients}>
          {m.newFromLens} from BeamX Lens · {was}: {p.newClients}
        </Stat>
      </div>

      <h2 className="section-title">Clients <span className="small muted">checked monthly</span></h2>
      <div className="stats">
        <Stat label="Active clients now" value={today.activeClients}>{today.pausedClients} paused</Stat>
        <Stat label="Paying clients" value={m.payingClients}>
          Paid us in the 3 months to the end of {short(month)} · {was}: {p.payingClients}
        </Stat>
      </div>

      <h2 className="section-title">Service quality <span className="small muted">proposed, checked monthly</span></h2>
      <div className="stats">
        <Stat label="First reply to clients" value={m.medianReplyHours == null ? '—' : fmtHours(m.medianReplyHours)}>
          Median, on {m.replied} of {m.requests} request{m.requests === 1 ? '' : 's'} clients opened · {was}: {p.medianReplyHours == null ? '—' : fmtHours(p.medianReplyHours)}
        </Stat>
        <Stat label={`Answered within ${m.replyTargetHours} h`} value={pct(m.withinTarget, m.targetDue)}>
          {m.withinTarget} of {m.targetDue} · {was}: {pct(p.withinTarget, p.targetDue)}
        </Stat>
        <Stat label="Client sites up" value={fmtPct(m.uptime)}>
          Average of {m.sites} site{m.sites === 1 ? '' : 's'} · {m.outages} outage{m.outages === 1 ? '' : 's'}
          {m.worstSite && <> · lowest {m.worstSite.name} {fmtPct(m.worstSite.pct)}</>} · {was}: {fmtPct(p.uptime)}
        </Stat>
        <Stat label="Milestones on time" value={m.milestonesDue ? `${m.milestonesOnTime} of ${m.milestonesDue}` : '—'} tone={m.milestonesLate ? 'red' : undefined}>
          Client milestones due in {short(month)}: {m.milestonesLate} late · {was}: {p.milestonesDue ? `${p.milestonesOnTime} of ${p.milestonesDue}` : '—'}
        </Stat>
      </div>

      <div className="card">
        <div className="card__body small muted">
          Not counted by Hub yet: money spent, prospects and proposals, GDI users, innovation, case studies, visibility and
          community. Their owners will type these in once the team has set targets and owners.
        </div>
      </div>
    </>
  );
}
