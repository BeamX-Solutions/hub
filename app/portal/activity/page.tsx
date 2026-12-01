import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { clientActivity, type Activity } from '@/lib/activity';
import { clientPage } from '@/lib/auth';
import { fmtDate } from '@/lib/format';

export const metadata = { title: 'Work log' };

export default async function WorkLog() {
  const me = await clientPage();
  // The client's work log: only entries marked client_visible, scoped to their company in the query.
  const items = (await clientActivity(me.clientId, { visibleOnly: true, limit: 300 }))
    .filter((a) => a.kind !== 'request_created' && a.kind !== 'request_status');
  const days: { day: string; items: Activity[] }[] = [];
  for (const a of items) {
    const day = fmtDate(a.created_at);
    if (days.at(-1)?.day === day) days.at(-1)!.items.push(a);
    else days.push({ day, items: [a] });
  }
  return (
    <>
      <PageHead title="Work log" sub={`Everything BeamX has done for ${me.clientName}, newest first.`} />
      <div className="card">
        {days.length === 0 ? <Empty>Nothing logged yet. Finished work will show up here.</Empty> : days.map((d) => (
          <section key={d.day} aria-label={d.day}>
            <div className="timeline-day">{d.day}</div>
            <ul className="timeline">
              {d.items.map((a) => (
                <li key={a.id}>
                  <span className="dot dot--done" />
                  <div className="timeline__body">
                    <div className="timeline__title">{a.summary.replace(/^Completed: /, '')}</div>
                    {a.detail ? <div className="small muted">{a.detail}</div>
                      : a.request_id && a.request_title ? <div className="small muted">Related to <Link href={`/portal/requests/${a.request_id}`}>&ldquo;{a.request_title}&rdquo;</Link></div>
                      : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
