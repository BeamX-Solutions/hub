import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDayYear, fmtMoney, todayISO } from '@/lib/format';
import { getPlan, invoicesFromPlan, perLabel, planFrequencyLabel, planItems } from '@/lib/plans';
import { managePlan } from '../actions';
import { PlanForm } from '../parts';

export const metadata = { title: 'Plan' };

const statusName: Record<string, string> = { draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void' };

export default async function PlanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  await staffPage();
  const id = Number((await params).id);
  const plan = Number.isInteger(id) && id > 0 ? await getPlan(id) : null;
  if (!plan) notFound();
  const { saved } = await searchParams;
  const [clients, items, invoices] = await Promise.all([clientOptions(), planItems(plan.id), invoicesFromPlan(plan.id)]);
  const op = (o: string, label: string) => (
    <ActionForm action={managePlan} reset={false} className="row">
      <input type="hidden" name="id" value={plan.id} />
      <input type="hidden" name="op" value={o} />
      {o === 'delete' ? <ConfirmButton confirm="Delete this plan? Invoices it already made are kept.">{label}</ConfirmButton>
        : <SubmitButton className="btn btn--ghost btn--sm">{label}</SubmitButton>}
    </ActionForm>
  );
  return (
    <>
      <PageHead title={plan.name} crumbs={<><Link href="/team/invoices">Invoices</Link> / <Link href="/team/invoices/plans">Plans</Link></>}
        sub={<><Link href={`/team/clients/${plan.client_id}`}>{plan.client_name}</Link> · {fmtMoney(plan.total)} {perLabel[plan.frequency]} · {plan.paused_at ? 'paused' : `next invoice ${fmtDayYear(plan.next_issue)}`}</>}>
        {plan.paused_at && <span className="badge badge--grey">Paused</span>}
      </PageHead>
      {saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>{saved === 'invoice' ? 'Saved. Its first invoice date has come, so the invoice is made: see below.' : 'Saved.'}</p>}
      <div className="grid2">
        <div className="card">
          <div className="card__head"><h2>Edit</h2></div>
          <div className="card__body"><PlanForm plan={plan} items={items} clients={clients} today={todayISO()} /></div>
        </div>
        <div className="stack">
          <div className="card">
            <dl className="kv">
              <dt>Bills</dt><dd>{planFrequencyLabel[plan.frequency]}</dd>
              <dt>Sending</dt><dd>{plan.auto_send ? 'Sent to the client automatically' : 'A draft for the team to check and send'}</dd>
              <dt>Client sees it</dt><dd>{plan.visible_to_client ? 'Yes, in their portal' : 'No'}</dd>
            </dl>
          </div>
          <div className="card">
            <div className="card__head"><h2>Invoices it made</h2></div>
            {invoices.length === 0 ? <div className="empty">None yet. The first is made on {fmtDayYear(plan.next_issue)}.</div> : (
              <ul className="list">
                {invoices.map((i) => (
                  <li key={i.id} className="row row--between">
                    <span><Link href={`/team/invoices/${i.id}`} className="item-title">{i.number}</Link> <span className="small faint">{fmtDayYear(i.issued_on)}</span></span>
                    <span className="small">{fmtMoney(i.total)} · {statusName[i.status] ?? i.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <div className="card__body stack">
              <p className="small muted" style={{ margin: 0 }}>{plan.paused_at ? 'Paused: no invoices are made.' : 'Pause it while a client is on hold. Deleting keeps the invoices it made.'}</p>
              {op(plan.paused_at ? 'resume' : 'pause', plan.paused_at ? 'Resume' : 'Pause')}
              {op('delete', 'Delete plan')}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
