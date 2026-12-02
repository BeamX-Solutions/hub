import Link from 'next/link';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { Empty, PageHead } from '@/components/ui';
import { adminPage } from '@/lib/auth';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { countOpenErrors, listErrors } from '@/lib/errors';
import { AdminTabs } from '@/components/AdminTabs';
import { manageErrors } from './actions';

export const metadata = { title: 'Errors' };

export default async function ErrorsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await adminPage();
  const fixed = (await searchParams).view === 'fixed';
  const rows = await listErrors(fixed ? 'fixed' : 'open');
  const op = (o: string, label: string, id?: number, danger = false) => (
    <ActionForm action={manageErrors} reset={false} className="row">
      {id && <input type="hidden" name="id" value={id} />}
      <input type="hidden" name="op" value={o} />
      {danger ? <ConfirmButton confirm="Delete all fixed errors?">{label}</ConfirmButton> : <SubmitButton className="btn btn--ghost btn--sm">{label}</SubmitButton>}
    </ActionForm>
  );
  return (
    <>
      <PageHead title="Admin" sub="Things that broke in Hub, for the team or for clients. Admins get an email when a new one appears." />
      <AdminTabs openErrors={fixed ? await countOpenErrors() : rows.length} />
      <div className="filters">
        <Link href="/team/errors" className={`btn btn--sm ${fixed ? 'btn--ghost' : ''}`} aria-current={!fixed ? 'page' : undefined}>Open</Link>
        <Link href="/team/errors?view=fixed" className={`btn btn--sm ${fixed ? '' : 'btn--ghost'}`} aria-current={fixed ? 'page' : undefined}>Fixed</Link>
      </div>
      {rows.length > 0 && <div className="row" style={{ marginBottom: 12 }}>{fixed ? op('clear-fixed', 'Clear fixed errors', undefined, true) : op('resolve-all', 'Mark all fixed')}</div>}
      <div className="card">
        {rows.length === 0 ? <Empty>{fixed ? 'Nothing here.' : 'No open errors. Good.'}</Empty> : (
          <ul className="list">
            {rows.map((e) => (
              <li key={e.id}>
                <div className="row row--between" style={{ alignItems: 'flex-start' }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="item-title" style={{ overflowWrap: 'anywhere' }}>{e.message}</div>
                    <div className="meta">
                      <span>{e.source === 'browser' ? 'Browser' : 'Server'}</span>
                      {e.route && <span>{e.method ? `${e.method} ` : ''}{e.route}</span>}
                      <span title={`First seen ${fmtDateTime(e.first_seen)}`}>{e.count} time{e.count === 1 ? '' : 's'}, last {timeAgo(e.last_seen)}</span>
                      {e.digest && <span>Ref {e.digest}</span>}
                    </div>
                    {e.stack && (
                      <details className="small" style={{ marginTop: 6 }}>
                        <summary className="muted">Details for a developer</summary>
                        <pre className="md-pre" style={{ marginTop: 6, maxHeight: 280, overflow: 'auto', fontSize: 12 }}>{e.stack}</pre>
                      </details>
                    )}
                  </div>
                  {fixed ? op('reopen', 'Reopen', e.id) : op('resolve', 'Mark fixed', e.id)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
