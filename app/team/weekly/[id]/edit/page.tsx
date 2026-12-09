import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { getReport, weekLabel } from '@/lib/weekly';
import { ReportForm } from '../../parts';

export const metadata = { title: 'Edit weekly report' };

export default async function EditWeeklyReport({ params }: { params: Promise<{ id: string }> }) {
  const me = await staffPage();
  const id = Number((await params).id);
  const r = Number.isInteger(id) && id > 0 ? await getReport(id) : null;
  if (!r) notFound();
  if (r.user_id !== me.id) redirect(`/team/weekly/${r.id}`);
  return (
    <div className="narrow-form">
      <PageHead title="Edit your weekly report" crumbs={<><Link href="/team/weekly">Weekly reports</Link> / <Link href={`/team/weekly/${r.id}`}>{weekLabel(r.week_of)}</Link></>} />
      <div className="card"><div className="card__body"><ReportForm id={r.id} body={r.body} /></div></div>
    </div>
  );
}
