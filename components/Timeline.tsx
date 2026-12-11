import Link from 'next/link';
import type { Activity } from '@/lib/activity';
import { fmtDateTime } from '@/lib/format';

const DONE_KINDS = ['task_done', 'work_logged', 'renewed', 'milestone_done'];

/**
 * Activity as a vertical timeline: finished work gets a filled green dot, everything else an open blue ring.
 * `linkBase` turns request ids into links on the right side of the app.
 */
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
          <span className={`dot ${DONE_KINDS.includes(a.kind) ? 'dot--done' : ''}`} />
          <div className="timeline__body">
            <div className="timeline__title">
              {a.request_id ? <Link href={`${linkBase}/${a.request_id}`}>{a.summary}</Link> : a.summary}
            </div>
            {a.detail && <div className="small muted" style={{ whiteSpace: 'pre-line' }}>{a.detail}</div>}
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
