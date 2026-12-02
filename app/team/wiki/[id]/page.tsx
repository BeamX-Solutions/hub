import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { Markdown } from '@/components/Markdown';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { getPage, titleIndex } from '@/lib/wiki';
import { manageWikiPage } from '../actions';

export const metadata = { title: 'Wiki' };

export default async function WikiPageView({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; restored?: string }>;
}) {
  const me = await staffPage();
  const id = Number((await params).id);
  const page = Number.isInteger(id) && id > 0 ? await getPage(id) : null;
  if (!page) notFound();
  const sp = await searchParams;
  const titles = await titleIndex();

  return (
    <>
      <PageHead title={page.title} crumbs={<Link href="/team/wiki">Wiki</Link>}
        sub={<>{[page.section, page.client_name].filter(Boolean).join(' · ')}{(page.section || page.client_name) && ' · '}Edited {timeAgo(page.updated_at)}{page.updated_by_name ? ` by ${page.updated_by_name}` : ''}</>}>
        <Link href={`/team/wiki/${page.id}/edit`} className="btn">Edit</Link>
      </PageHead>
      {sp.saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>Saved.</p>}
      {sp.restored && <p className="notice" role="status" style={{ marginBottom: 14 }}>Earlier version restored. The version before it is still in the history.</p>}

      <div className="grid2">
        <article className="card wiki-page">
          <div className="card__body">
            {page.body.trim() ? <Markdown text={page.body} titles={titles} /> : <p className="muted">This page is empty. <Link href={`/team/wiki/${page.id}/edit`}>Write something</Link>.</p>}
          </div>
        </article>
        <div className="stack">
          <div className="card">
            <dl className="kv">
              {page.client_id && <><dt>Client</dt><dd><Link href={`/team/clients/${page.client_id}`}>{page.client_name}</Link></dd></>}
              <dt>Created</dt><dd>{fmtDateTime(page.created_at)}{page.created_by_name ? ` by ${page.created_by_name}` : ''}</dd>
              <dt>History</dt><dd><Link href={`/team/wiki/${page.id}/history`}>Earlier versions</Link></dd>
            </dl>
          </div>
          <div className="card">
            <div className="card__body stack">
              <ActionForm action={manageWikiPage} reset={false} className="row">
                <input type="hidden" name="id" value={page.id} />
                <input type="hidden" name="op" value={page.pinned ? 'unpin' : 'pin'} />
                <SubmitButton className="btn btn--ghost btn--sm">{page.pinned ? 'Unpin' : 'Pin to the top'}</SubmitButton>
              </ActionForm>
              {me.isAdmin && (
                <ActionForm action={manageWikiPage} reset={false} className="row">
                  <input type="hidden" name="id" value={page.id} />
                  <input type="hidden" name="op" value="delete" />
                  <ConfirmButton confirm="Delete this page and its history?">Delete page</ConfirmButton>
                </ActionForm>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
