import { fmtDateTime } from '@/lib/format';
import type { Comment, Request } from '@/lib/requests';

/** The original request followed by its conversation. `viewer` decides how authors are labelled. */
export function Thread({ request, comments, viewer }: { request: Request; comments: Comment[]; viewer: 'staff' | 'client' }) {
  const who = (name: string | null, kind: 'staff' | 'client' | null) => {
    if (!name) return 'Former user';
    if (kind === 'staff') return viewer === 'client' ? `${name} · BeamX` : name;
    return viewer === 'staff' ? `${name} · ${request.client_name}` : name;
  };
  return (
    <div className="thread">
      <article className={`msg ${request.creator_kind === 'staff' ? 'msg--team' : ''}`}>
        <div className="msg__head">
          <span className="msg__author">{who(request.creator_name, request.creator_kind)}</span>
          <span className="faint">opened this request · {fmtDateTime(request.created_at)}</span>
        </div>
        <div className="msg__body">{request.body || <span className="faint">No details given.</span>}</div>
      </article>
      {comments.map((c) => (
        <article key={c.id} className={`msg ${c.author_kind === 'staff' ? 'msg--team' : ''} ${c.internal ? 'msg--internal' : ''}`}>
          <div className="msg__head">
            <span className="msg__author">{who(c.author_name, c.author_kind)}</span>
            <span className="faint">{fmtDateTime(c.created_at)}</span>
            {c.internal && <span className="badge badge--amber">Internal note: client cannot see this</span>}
          </div>
          <div className="msg__body">{c.body}</div>
        </article>
      ))}
    </div>
  );
}
