import { fmtDateTime } from '@/lib/format';
import { fmtSize, isImage, type Attachment } from '@/lib/attachments';
import type { Comment, Request } from '@/lib/requests';
import { Avatar } from './ui';

/**
 * The original request followed by its conversation, as message bubbles: the client's in grey,
 * the team's in light blue, internal notes (team view only) in yellow. `viewer` decides how authors are labelled.
 */
export function Thread({ request, comments, viewer, attachments = [] }: {
  request: Request; comments: Comment[]; viewer: 'staff' | 'client'; attachments?: Attachment[];
}) {
  const who = (name: string | null, kind: 'staff' | 'client' | null) => {
    if (!name) return 'Former user';
    return kind === 'staff' && viewer === 'client' ? `${name} · BeamX` : name;
  };
  const Msg = ({ name, kind, at, body, internal = false, viaEmail = false, files = [] }: {
    name: string | null; kind: 'staff' | 'client' | null; at: Date; body: React.ReactNode; internal?: boolean; viaEmail?: boolean; files?: Attachment[];
  }) => (
    <article className={`msg ${kind === 'staff' ? 'msg--team' : 'msg--client'} ${internal ? 'msg--internal' : ''}`}>
      <Avatar name={name} size="lg" />
      <div className="msg__bubble">
        <div className="msg__head">
          <span className="msg__author">{who(name, kind)}</span>
          {internal && <span className="msg__tag">Team only</span>}
          {viaEmail && <span className="msg__via">By email</span>}
          <span className="msg__time">{fmtDateTime(at)}</span>
        </div>
        <div className="msg__body">{body}</div>
        {files.length > 0 && <Files files={files} />}
      </div>
    </article>
  );
  return (
    <div className="thread">
      <Msg name={request.creator_name} kind={request.creator_kind} at={request.created_at}
        body={request.body || <span className="faint">No details given.</span>} files={attachments.filter((a) => a.comment_id == null)} />
      {comments.map((c) => (
        <Msg key={c.id} name={c.author_name} kind={c.author_kind} at={c.created_at} body={c.body} internal={c.internal} viaEmail={c.via_email} files={attachments.filter((a) => a.comment_id === c.id)} />
      ))}
    </div>
  );
}

/** A message's attachments: images as thumbnails, other files as a name and size. All open through /files/[id]. */
function Files({ files }: { files: Attachment[] }) {
  return (
    <div className="msg__files">
      {files.map((f) => isImage(f.content_type) ? (
        <a key={f.id} href={`/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="msg__thumb" title={f.filename}>
          {/* eslint-disable-next-line @next/next/no-img-element -- served through Hub's own permission check */}
          <img src={`/files/${f.id}`} alt={f.filename} loading="lazy" />
        </a>
      ) : (
        <a key={f.id} href={`/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="msg__file">
          <span className="msg__file-ext">{f.filename.split('.').pop()?.toUpperCase()}</span>
          <span className="msg__file-name">{f.filename}</span>
          <span className="small faint">{fmtSize(f.size_bytes)}</span>
        </a>
      ))}
    </div>
  );
}
