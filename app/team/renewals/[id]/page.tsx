import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDateTime, fmtDayYear, fmtMoney } from '@/lib/format';
import { getRenewal, kindLabel, remindersSent } from '@/lib/renewals';
import { projectOptions } from '@/lib/vault';
import { manageRenewal } from '../actions';
import { ExpiryBadge, RenewalForm, RenewForm } from '../parts';

export const metadata = { title: 'Renewal' };

const stageLabel = (s: number) => (s === 0 ? 'Expired notice' : `${s}-day reminder`);

export default async function RenewalPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }>;
}) {
  const me = await staffPage();
  const id = Number((await params).id);
  const r = Number.isInteger(id) && id > 0 ? await getRenewal(id) : null;
  if (!r) notFound();
  const { saved } = await searchParams;
  const [clients, projects, reminders] = await Promise.all([clientOptions(), projectOptions(), remindersSent(r.id)]);
  const account = r.client_name ?? 'BeamX (our own)';

  return (
    <>
      <PageHead title={r.name} crumbs={<Link href="/team/renewals">Renewals</Link>}
        sub={[kindLabel[r.kind], account, r.project_name].filter(Boolean).join(' · ')}>
        {r.stopped_at && <span className="badge badge--amber">Not tracked</span>}
      </PageHead>
      {saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>Saved.</p>}

      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Details</h2></div>
            <dl className="kv">
              <dt>Expires</dt><dd><ExpiryBadge r={r} stopped={!!r.stopped_at} /></dd>
              <dt>Account</dt><dd>{r.client_id ? <Link href={`/team/clients/${r.client_id}`}>{account}</Link> : account}</dd>
              <dt>Provider</dt><dd>{r.provider ?? <span className="faint">Not saved</span>}</dd>
              <dt>Cost</dt><dd>{r.cost ? fmtMoney(r.cost, r.currency) : <span className="faint">Not saved</span>}</dd>
              <dt>Auto-renews</dt><dd>{r.auto_renew ? 'Yes' : 'No'}</dd>
              <dt>Client sees it</dt><dd>{r.client_id && r.visible_to_client ? 'Yes, in their portal' : 'No'}</dd>
              <dt>Last renewed</dt><dd>{r.last_renewed_on ? fmtDayYear(r.last_renewed_on) : <span className="faint">Not recorded</span>}</dd>
              {r.notes && <><dt>Notes</dt><dd className="pre">{r.notes}</dd></>}
            </dl>
          </div>
          <div className="card">
            <div className="card__head"><h2>Edit</h2></div>
            <div className="card__body"><RenewalForm renewal={r} clients={clients} projects={projects} /></div>
          </div>
        </div>

        <div className="stack">
          {!r.stopped_at && (
            <div className="card">
              <div className="card__head"><h2>Renewed it?</h2></div>
              <div className="card__body stack">
                <p className="small muted" style={{ margin: 0 }}>Set the new expiry date. Reminders then start again from there.</p>
                <RenewForm r={r} />
              </div>
            </div>
          )}
          <div className="card">
            <div className="card__head"><h2>Reminders sent</h2></div>
            {reminders.length === 0 ? <div className="empty">None yet. The first goes out 30 days before expiry.</div> : (
              <ul className="list">
                {reminders.map((x) => (
                  <li key={`${x.expires_on}-${x.stage}`}>
                    <div>{stageLabel(x.stage)}</div>
                    <div className="small faint">{fmtDateTime(x.sent_at)} · for {fmtDayYear(x.expires_on)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <div className="card__head"><h2>{r.stopped_at ? 'Not tracked' : 'Stop tracking'}</h2></div>
            <div className="card__body stack">
              <p className="small muted" style={{ margin: 0 }}>
                {r.stopped_at ? 'No reminders are sent for this. Track it again to bring it back.' : 'For things that were cancelled or moved away from BeamX. No more reminders.'}
              </p>
              <ActionForm action={manageRenewal} reset={false} className="row">
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="op" value={r.stopped_at ? 'resume' : 'stop'} />
                <SubmitButton className="btn btn--ghost btn--sm" confirm={r.stopped_at ? undefined : 'Stop all reminders for this?'}>{r.stopped_at ? 'Track again' : 'Stop tracking'}</SubmitButton>
              </ActionForm>
              {me.isAdmin && (
                <ActionForm action={manageRenewal} reset={false} className="row">
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="op" value="delete" />
                  <ConfirmButton confirm="Delete this renewal for good?">Delete</ConfirmButton>
                </ActionForm>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
