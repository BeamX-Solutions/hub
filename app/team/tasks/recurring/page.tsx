import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDayYear } from '@/lib/format';
import { frequencyLabel, leadLabel, listSchedules } from '@/lib/recurring';

export const metadata = { title: 'Recurring tasks' };

export default async function RecurringPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await staffPage();
  const { deleted } = await searchParams;
  const rows = await listSchedules();
  return (
    <>
      <PageHead title="Recurring tasks" crumbs={<Link href="/team/tasks">Tasks</Link>}
        sub="Maintenance that comes round again: backups, updates, checks. Each one puts a task on the board ahead of its due date.">
        <Link href="/team/tasks/recurring/new" className="btn">New recurring task</Link>
      </PageHead>
      {deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Recurring task deleted. Tasks it already made are still on the board.</p>}
      <div className="card">
        {rows.length === 0 ? (
          <Empty>None yet. Good first ones: <Link href="/team/tasks/recurring/new">monthly plugin updates</Link> for each WordPress client, or a weekly backup check.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Task</th><th>Repeats</th><th>Next due</th><th>Assigned to</th><th>Client</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/team/tasks/recurring/${s.id}`} className="item-title">{s.title}</Link>
                      {s.paused_at && <span className="badge badge--grey" style={{ marginLeft: 8 }}>Paused</span>}
                    </td>
                    <td className="small">{frequencyLabel[s.frequency]}</td>
                    <td className="small nowrap">{fmtDayYear(s.next_due)}<div className="faint">{leadLabel(s.lead_days).toLowerCase()}</div></td>
                    <td className="small">{s.assignee_name ?? <span className="faint">Anyone</span>}</td>
                    <td className="small">{s.client_name ?? <span className="faint">Internal</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
