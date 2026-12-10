import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { Empty, PageHead } from '@/components/ui';
import { CopyButton, Reveal } from '@/components/VaultReveal';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { listStaff } from '@/lib/users';
import { accessList, categoryShort, categoryTone, eventLabel, getCredential, listEvents, projectOptions } from '@/lib/vault';
import { manageCredential, setCredentialAccess } from '../actions';
import { CredentialForm } from '../CredentialForm';

export const metadata = { title: 'Login' };

export default async function CredentialPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }>;
}) {
  const me = await staffPage();
  const id = Number((await params).id);
  const c = Number.isInteger(id) && id > 0 ? await getCredential(id, me) : null;
  if (!c) notFound();
  const { saved } = await searchParams;
  const [reveals, history, clients, projects, staff, ticked] = await Promise.all([
    listEvents(me, { credentialId: c.id, revealsOnly: true, limit: 10 }),
    listEvents(me, { credentialId: c.id, limit: 50 }),
    clientOptions(), projectOptions(),
    me.isAdmin ? listStaff() : Promise.resolve([]), accessList(c.id),
  ]);
  const others = staff.filter((u) => u.active && u.role !== 'admin');
  const account = c.client_name ?? 'BeamX (our own account)';

  return (
    <div className="narrow">
      <PageHead
        title={c.label}
        crumbs={<Link href="/team/vault">Vault</Link>}
        sub={<>{c.client_id ? <Link href={`/team/clients/${c.client_id}`}>{account}</Link> : account}{c.project_name ? ` · ${c.project_name}` : ''}</>}
      >
        {c.archived_at && <span className="badge badge--amber">Archived</span>}
        <span className={`badge badge--${categoryTone[c.category]}`}>{categoryShort[c.category]}</span>
      </PageHead>

      {saved && <p className="notice" role="status" style={{ marginBottom: 16 }}>Saved.</p>}

      <div className="stack">
        <div className="card">
          <div className="card__head"><h2>Login details</h2></div>
          <div className="card__body form">
            <div className="field">
              <span className="label">Login URL</span>
              <div className="ro-field">
                {c.url
                  ? <a className="ro-field__value" href={c.url} target="_blank" rel="noopener noreferrer">{c.url.replace(/^https?:\/\//, '')}</a>
                  : <span className="ro-field__value faint">Not saved</span>}
              </div>
            </div>
            <div className="field">
              <span className="label">Username</span>
              <div className="ro-field">
                <code className="ro-field__value">{c.username ?? '—'}</code>
                {c.username && <CopyButton value={c.username} />}
              </div>
            </div>
            <div className="field">
              <span className="label">Password</span>
              {c.has_password ? <Reveal id={c.id} kind="password" label="Reveal" variant="field" /> : <div className="ro-field"><span className="ro-field__value faint">Not saved</span></div>}
            </div>
            <div className="field">
              <span className="label">Two-step code</span>
              {c.has_totp ? <Reveal id={c.id} kind="code" label="Show current code" variant="ring" /> : <span className="small faint">No 2FA key saved for this login.</span>}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card__head"><h2>Notes</h2><span className="small faint">encrypted</span></div>
          <div className="card__body">
            {c.has_notes ? <Reveal id={c.id} kind="notes" label="Reveal notes" variant="block" /> : <span className="faint">No notes.</span>}
          </div>
        </div>

        <div className="card">
          <div className="card__head"><h2>Recent reveals</h2>{me.isAdmin && <Link href="/team/vault/log" className="small">Full access log</Link>}</div>
          {reveals.length === 0 ? <Empty>Nobody has revealed anything here yet.</Empty> : (
            <ul className="list">
              {reveals.map((e) => (
                <li key={e.id} className="row row--between">
                  <span className="grow"><strong>{e.user_name ?? 'Former user'}</strong> <span className="small faint">{eventLabel[e.action]}</span></span>
                  <span className="small faint" title={fmtDateTime(e.created_at)}>{timeAgo(e.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="card__head">
            <h2>Who can see it</h2>
            <span className="small faint">{c.everyone ? 'Everyone on the team' : c.access_count ? `Admins and ${c.access_count} other${c.access_count === 1 ? '' : 's'}` : 'Admins only'}</span>
          </div>
          <div className="card__body">
            {!me.isAdmin ? (
              <p className="small muted" style={{ margin: 0 }}>
                {c.everyone ? 'Everyone on the team can see this login.' : 'This login is shared with you and the admins only.'} Admins decide who can see each login.
              </p>
            ) : (
              <ActionForm action={setCredentialAccess} reset={false} className="form">
                <input type="hidden" name="id" value={c.id} />
                <label className="check"><input type="radio" name="everyone" value="yes" defaultChecked={c.everyone} /> Everyone on the team</label>
                <label className="check"><input type="radio" name="everyone" value="no" defaultChecked={!c.everyone} /> Only admins and the people ticked below</label>
                {others.length === 0 ? <p className="small faint" style={{ margin: 0 }}>Everyone else on the team is an admin, and admins see every login.</p> : (
                  <fieldset className="access-people">
                    <legend className="small muted">People who aren&apos;t admins (used when &quot;Only admins and the people ticked&quot; is chosen)</legend>
                    {others.map((u) => (
                      <label key={u.id} className="check small"><input type="checkbox" name="people" value={u.id} defaultChecked={ticked.includes(u.id)} /> {u.name}</label>
                    ))}
                  </fieldset>
                )}
                <div><SubmitButton className="btn btn--sm" pending="Saving…">Save who can see it</SubmitButton></div>
              </ActionForm>
            )}
          </div>
        </div>

        <details className="card disclosure-card">
          <summary className="card__head"><h2>Edit login</h2><span className="small faint">Change details or replace the password</span></summary>
          <div className="card__body"><CredentialForm credential={c} clients={clients} projects={projects} /></div>
        </details>

        <details className="card disclosure-card">
          <summary className="card__head"><h2>History and archive</h2><span className="small faint">{history.length} event{history.length === 1 ? '' : 's'}</span></summary>
          <ul className="list">
            {history.map((e) => (
              <li key={e.id} className="row row--between">
                <span className="grow">{e.user_name ?? 'Former user'} <span className="faint">{eventLabel[e.action]}</span></span>
                <span className="small faint">{fmtDateTime(e.created_at)}</span>
              </li>
            ))}
          </ul>
          <div className="card__body stack" style={{ borderTop: '1px solid var(--border)' }}>
            <p className="small muted" style={{ margin: 0 }}>
              {c.archived_at ? `Archived ${timeAgo(c.archived_at)}. It's hidden from the main list but still works.` : 'Archive logins you no longer use. They move out of the main list but are kept.'}
            </p>
            <div className="row">
              <ActionForm action={manageCredential} reset={false} className="row">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="op" value={c.archived_at ? 'restore' : 'archive'} />
                <SubmitButton className="btn btn--ghost btn--sm" confirm={c.archived_at ? undefined : 'Archive this login? It moves out of the main list.'}>{c.archived_at ? 'Restore' : 'Archive'}</SubmitButton>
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
        </details>
      </div>
    </div>
  );
}
