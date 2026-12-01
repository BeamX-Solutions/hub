import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { Empty, PageHead } from '@/components/ui';
import { CopyButton, Reveal } from '@/components/VaultReveal';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { categoryLabel, eventLabel, getCredential, listEvents, projectOptions } from '@/lib/vault';
import { manageCredential } from '../actions';
import { CredentialForm } from '../CredentialForm';

export const metadata = { title: 'Login' };

export default async function CredentialPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }>;
}) {
  const me = await staffPage();
  const { id: raw } = await params;
  const id = Number(raw);
  const c = Number.isInteger(id) && id > 0 ? await getCredential(id) : null;
  if (!c) notFound();
  const { saved } = await searchParams;
  const [events, clients, projects] = await Promise.all([listEvents({ credentialId: c.id, limit: 50 }), clientOptions(), projectOptions()]);
  const account = c.client_name ?? 'BeamX (our own account)';

  return (
    <>
      <PageHead
        title={c.label}
        crumbs={<Link href="/team/vault">Vault</Link>}
        sub={[categoryLabel[c.category], account, c.project_name].filter(Boolean).join(' · ')}
      >
        {c.archived_at && <span className="badge badge--amber">Archived</span>}
      </PageHead>

      {saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>Saved.</p>}

      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Login details</h2></div>
            <dl className="kv">
              <dt>Account</dt>
              <dd>{c.client_id ? <Link href={`/team/clients/${c.client_id}`}>{account}</Link> : account}</dd>
              <dt>Login page</dt>
              <dd>{c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.url}</a> : <span className="faint">Not saved</span>}</dd>
              <dt>Username</dt>
              <dd>{c.username ? <span className="row"><code className="secret__value">{c.username}</code><CopyButton value={c.username} /></span> : <span className="faint">Not saved</span>}</dd>
              <dt>Password</dt>
              <dd>{c.has_password ? <Reveal id={c.id} kind="password" label="Reveal password" /> : <span className="faint">Not saved</span>}</dd>
              <dt>2FA code</dt>
              <dd>{c.has_totp ? <Reveal id={c.id} kind="code" label="Show current code" /> : <span className="faint">No 2FA key saved</span>}</dd>
              <dt>Notes</dt>
              <dd>{c.has_notes ? <Reveal id={c.id} kind="notes" label="Reveal notes" /> : <span className="faint">None</span>}</dd>
            </dl>
          </div>

          <div className="card">
            <div className="card__head"><h2>Edit login</h2></div>
            <div className="card__body">
              <CredentialForm credential={c} clients={clients} projects={projects} />
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Access log</h2><span className="small faint">last 50</span></div>
            {events.length === 0 ? <Empty>No activity yet.</Empty> : (
              <ul className="list">
                {events.map((e) => (
                  <li key={e.id}>
                    <div><strong>{e.user_name ?? 'Someone removed'}</strong> {eventLabel[e.action]}</div>
                    <div className="small faint" title={fmtDateTime(e.created_at)}>{timeAgo(e.created_at)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card__head"><h2>{c.archived_at ? 'Archived' : 'Archive'}</h2></div>
            <div className="card__body stack">
              <p className="small muted" style={{ margin: 0 }}>
                {c.archived_at
                  ? `Archived ${timeAgo(c.archived_at)}. It's hidden from the main list but still works.`
                  : 'Archive logins you no longer use. They move out of the main list but are kept.'}
              </p>
              <ActionForm action={manageCredential} reset={false} className="row">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="op" value={c.archived_at ? 'restore' : 'archive'} />
                <SubmitButton className="btn btn--ghost btn--sm">{c.archived_at ? 'Restore' : 'Archive'}</SubmitButton>
              </ActionForm>
              {me.isAdmin && (
                <ActionForm action={manageCredential} reset={false} className="row">
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="op" value="delete" />
                  <ConfirmButton confirm="Delete this login for good?">Delete permanently</ConfirmButton>
                </ActionForm>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
