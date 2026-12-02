import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReportView } from '@/components/ReportView';
import { clientPage } from '@/lib/auth';
import { isMonth, reportData, reportMeta } from '@/lib/reports';
import { timeTrackingOn } from '@/lib/settings';

export const metadata = { title: 'Monthly report' };

export default async function PortalReport({ params }: { params: Promise<{ month: string }> }) {
  const me = await clientPage();
  const { month } = await params;
  if (!isMonth(month)) notFound();
  // The client's own report only, and only once the team has published it.
  const meta = await reportMeta(me.clientId, month);
  if (!meta.published_at) notFound();
  const data = await reportData(me.clientId, month, await timeTrackingOn());
  return (
    <div className="narrow">
      <div className="crumbs no-print" style={{ marginBottom: 12 }}><Link href="/portal/reports">Reports</Link></div>
      <ReportView clientName={me.clientName ?? ''} month={month} note={meta.note} data={data} linkBase="/portal/requests" />
    </div>
  );
}
