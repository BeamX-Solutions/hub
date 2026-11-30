import Link from 'next/link';
import type { Activity } from '@/lib/activity';
import { fmtDateTime } from '@/lib/format';

/** A list of activity entries. `linkBase` turns request ids into links on the right side of the app. */
export function Timeline({ items, linkBase, showClient = false, showVisibility = false }: {
  items: Activity[];
  linkBase: '/team/requests' | '/portal/requests';
  showClient?: boolean;
  showVisibility?: boolean;
}) {
  if (items.length === 0) return <div className="empty">Nothing yet.</div>;
  return (
    <ul className="timeline">
      {items.map((a) => (
        <li key={a.id}>
          <span className={`dot ${a.kind === 'task_done' || a.kind === 'work_logged' ? 'dot--done' : a.actor_kind === 'client' ? 'dot--client' : ''}`} />
          <div>
            <div>
              {a.request_id ? <Link href={`${linkBase}/${a.request_id}`} style={{ color: 'inherit' }}>{a.summary}</Link> : a.summary}
            </div>
            <div className="meta">
              {showClient && a.client_name && <span>{a.client_name}</span>}
              {a.actor_name && <span>{a.actor_name}</span>}
              <span>{fmtDateTime(a.created_at)}</span>
              {showVisibility && !a.client_visible && a.client_id && <span>team only</span>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
