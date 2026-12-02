import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { monthLabel, publishedMonths } from '@/lib/reports';

export const metadata = { title: 'Reports' };

export default async function PortalReports() {
  const me = await clientPage();
  const months = await publishedMonths(me.clientId);
  return (
    <>
      <PageHead title="Monthly reports" sub={`A summary each month of what BeamX did for ${me.clientName}.`} />
      <div className="card">
        {months.length === 0 ? <Empty>Your first monthly report will appear here.</Empty> : (
          <ul className="list">
            {months.map((m) => (
              <li key={m.month} className="row row--between">
                <Link href={`/portal/reports/${m.month}`} className="item-title">{monthLabel(m.month)}</Link>
                <span className="small faint">Report</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
