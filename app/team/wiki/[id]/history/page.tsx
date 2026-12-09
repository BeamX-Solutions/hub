import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Markdown } from '@/components/Markdown';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { getPage, getRevision, revisions, titleIndex } from '@/lib/wiki';
import { restoreRevision } from '../../actions';

export const metadata = { title: 'Page history' };

export default async function WikiHistory({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ rev?: string }> }) {
  await staffPage();
  const id = Number((await params).id);
  const page = Number.isInteger(id) && id > 0 ? await getPage(id) : null;
  if (!page) notFound();
  const { rev } = await searchParams;
  const list = await revisions(page.id);
  const current = list[0]?.id;
  const shown = /^\d+$/.test(rev ?? '') ? await getRevision(page.id, Number(rev)) : null;
  const titles = shown ? await titleIndex() : new Map<string, number>();

  return (
    <>
      <PageHead title="History" crumbs={<><Link href="/team/wiki">Wiki</Link> / <Link href={`/team/wiki/${page.id}`}>{page.title}</Link></>}
        sub={`${list.length} saved version${list.length === 1 ? '' : 's'} of this page.`} />
      <div className="grid2">
        <div>
          {shown ? (
            <article className="card wiki-page">
              <div className="card__head">
                <h2>{shown.id === current ? 'Current version' : `Version from ${fmtDateTime(shown.created_at)}`}</h2>
                {shown.id !== current && (
                  <ActionForm action={restoreRevision} reset={false} className="row">
                    <input type="hidden" name="id" value={page.id} />
                    <input type="hidden" name="revId" value={shown.id} />
                    <SubmitButton className="btn btn--sm" pending="Restoring…" confirm="Replace the page with this version? The current one stays in the history.">Restore this version</SubmitButton>
                  </ActionForm>
                )}
              </div>
              <div className="card__body">
                {shown.title !== page.title && <p className="small muted" style={{ marginTop: 0 }}>Titled &ldquo;{shown.title}&rdquo; then.</p>}
                {shown.body.trim() ? <Markdown text={shown.body} titles={titles} /> : <p className="muted">Empty.</p>}
              </div>
            </article>
          ) : (
            <div className="card"><div className="empty">Pick a version on the right to read it, and restore it if you need to.</div></div>
          )}
        </div>
        <div className="card">
          <ul className="list">
            {list.map((r) => (
              <li key={r.id} className={shown?.id === r.id ? 'is-current' : undefined}>
                <Link href={`/team/wiki/${page.id}/history?rev=${r.id}`} className="item-title">{fmtDateTime(r.created_at)}</Link>
                <div className="meta"><span>{r.edited_by_name ?? 'Unknown'}</span>{r.id === current && <span>Current</span>}{r.title !== page.title && <span>&ldquo;{r.title}&rdquo;</span>}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
