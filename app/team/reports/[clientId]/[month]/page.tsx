import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { ReportView } from '@/components/ReportView';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { fmtDateTime } from '@/lib/format';
import { isReportMonth, monthLabel, reportData, reportMeta } from '@/lib/reports';
import { timeTrackingOn } from '@/lib/settings';
import { saveReport, unpublishReport } from '../../actions';

export const metadata = { title: 'Report' };

export default async function TeamReportPage({ params }: { params: Promise<{ clientId: string; month: string }> }) {
  await staffPage();
  const { clientId, month } = await params;
  const client = /^\d+$/.test(clientId) ? await getClient(Number(clientId)) : null;
  if (!client || !isReportMonth(month)) notFound();
  const [meta, data] = await Promise.all([reportMeta(client.id, month), timeTrackingOn().then((t) => reportData(client.id, month, t))]);

  return (
    <>
      <PageHead title={`${client.name} · ${monthLabel(month)}`} crumbs={<Link href={`/team/reports?month=${month}`}>Reports</Link>}
        sub={meta.published_at ? `Published ${fmtDateTime(meta.published_at)}${meta.published_by_name ? ` by ${meta.published_by_name}` : ''}. The client can see it.` : 'Not published yet. Only the team can see this.'}>
        {meta.published_at ? <span className="badge badge--green">Published</span> : <span className="badge badge--grey">Draft</span>}
      </PageHead>
      <div className="grid2">
        <ReportView clientName={client.name} month={month} note={meta.note} data={data} linkBase="/team/requests" />
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Note to the client</h2></div>
            <div className="card__body">
              <ActionForm action={saveReport} reset={false}>
                <input type="hidden" name="clientId" value={client.id} />
                <input type="hidden" name="month" value={month} />
                <textarea name="note" rows={6} defaultValue={meta.note ?? ''} aria-label="Note"
                  placeholder={`e.g. A busy month: the new menu went live and we renewed your SSL certificate. Next month we'll start on the booking page.`} />
                <div className="row">
                  <SubmitButton className="btn btn--ghost" pending="Saving…">Save note</SubmitButton>
                  <SubmitButton name="publish" value="1" pending="Publishing…"
                    confirm={meta.published_at ? undefined : `Publish it and email ${client.name}'s portal users?`}>{meta.published_at ? 'Save and update' : 'Save and publish'}</SubmitButton>
                </div>
                <p className="small muted" style={{ margin: 0 }}>Publishing adds it to {client.name}&rsquo;s portal and emails their portal users once.</p>
              </ActionForm>
            </div>
          </div>
          {meta.published_at && (
            <div className="card">
              <div className="card__head"><h2>Unpublish</h2></div>
              <div className="card__body stack">
                <p className="small muted" style={{ margin: 0 }}>Takes it out of the client&rsquo;s portal. Publishing again won&rsquo;t send a second email.</p>
                <ActionForm action={unpublishReport} reset={false} className="row">
                  <input type="hidden" name="clientId" value={client.id} />
                  <input type="hidden" name="month" value={month} />
                  <SubmitButton className="btn btn--ghost btn--sm" confirm="Take it out of the client's portal?">Unpublish</SubmitButton>
                </ActionForm>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
