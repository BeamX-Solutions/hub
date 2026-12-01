import { fmtDateTime } from '@/lib/format';
import type { Comment, Request } from '@/lib/requests';
import { Avatar } from './ui';

/**
 * The original request followed by its conversation, as message bubbles: the client's in grey,
 * the team's in light blue, internal notes (team view only) in yellow. `viewer` decides how authors are labelled.
 */
export function Thread({ request, comments, viewer }: { request: Request; comments: Comment[]; viewer: 'staff' | 'client' }) {
  const who = (name: string | null, kind: 'staff' | 'client' | null) => {
    if (!name) return 'Former user';
    return kind === 'staff' && viewer === 'client' ? `${name} · BeamX` : name;
  };
  const Msg = ({ name, kind, at, body, internal = false }: {
    name: string | null; kind: 'staff' | 'client' | null; at: Date; body: React.ReactNode; internal?: boolean;
  }) => (
    <article className={`msg ${kind === 'staff' ? 'msg--team' : 'msg--client'} ${internal ? 'msg--internal' : ''}`}>
      <Avatar name={name} size="lg" />
      <div className="msg__bubble">
        <div className="msg__head">
          <span className="msg__author">{who(name, kind)}</span>
          {internal && <span className="msg__tag">Team only</span>}
          <span className="msg__time">{fmtDateTime(at)}</span>
        </div>
        <div className="msg__body">{body}</div>
      </div>
    </article>
  );
  return (
    <div className="thread">
      <Msg name={request.creator_name} kind={request.creator_kind} at={request.created_at}
        body={request.body || <span className="faint">No details given.</span>} />
      {comments.map((c) => (
        <Msg key={c.id} name={c.author_name} kind={c.author_kind} at={c.created_at} body={c.body} internal={c.internal} />
      ))}
    </div>
  );
}
