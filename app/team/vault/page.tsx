import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { timeAgo } from '@/lib/format';
import { CATEGORIES, categoryLabel, categoryShort, categoryTone, listCredentials, type Category } from '@/lib/vault';

export const metadata = { title: 'Vault' };

type Search = { q?: string; client?: string; category?: string; view?: string; deleted?: string };

const host = (url: string) => { try { return new URL(url).host; } catch { return url; } };

export default async function VaultPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await staffPage();
  const sp = await searchParams;
  const archived = sp.view === 'archived';
  const internal = sp.client === 'internal';
  const clientId = !internal && /^\d+$/.test(sp.client ?? '') ? Number(sp.client) : null;
  const category = (CATEGORIES as readonly string[]).includes(sp.category ?? '') ? (sp.category as Category) : null;
  const q = sp.q?.trim().slice(0, 100) || null;

  const [rows, clients] = await Promise.all([
    listCredentials(me, { clientId, internal, category, q, archived }),
    clientOptions(),
  ]);
  const filtered = !!(q || clientId || internal || category);
  const keep = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q && { q }), ...(sp.client && { client: sp.client }), ...(category && { category }), ...extra });
    const s = p.toString();
    return s ? `/team/vault?${s}` : '/team/vault';
  };

  return (
    <>
      <PageHead title="Credentials vault" sub="Client logins, hosting and domains. Secrets stay hidden until you reveal them, and every reveal is logged.">
        {me.isAdmin && <Link href="/team/vault/log" className="btn btn--ghost">Access log</Link>}
        <Link href="/team/vault/import" className="btn btn--ghost">Import</Link>
        <Link href={clientId ? `/team/vault/new?client=${clientId}` : '/team/vault/new'} className="btn">Add login</Link>
      </PageHead>

      {sp.deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Login deleted. The access log keeps a record of it.</p>}

      <nav className="tabs" aria-label="Active or archived">
        <Link href={keep({})} className="tab" aria-current={!archived ? 'page' : undefined}>Active</Link>
        <Link href={keep({ view: 'archived' })} className="tab" aria-current={archived ? 'page' : undefined}>Archived</Link>
      </nav>

      <form className="filters" action="/team/vault">
        {archived && <input type="hidden" name="view" value="archived" />}
        <input type="search" name="q" defaultValue={q ?? ''} placeholder="Search label, username, site or client" aria-label="Search" style={{ maxWidth: 300 }} />
        <select name="client" defaultValue={sp.client ?? ''} aria-label="Client">
          <option value="">All accounts</option>
          <option value="internal">BeamX (our own)</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="category" defaultValue={category ?? ''} aria-label="Category">
          <option value="">All categories</option>
          {CATEGORIES.map((k) => <option key={k} value={k}>{categoryLabel[k]}</option>)}
        </select>
        <button className="btn btn--ghost btn--sm">Filter</button>
        {filtered && <Link href={archived ? '/team/vault?view=archived' : '/team/vault'} className="small">Clear</Link>}
      </form>

      <div className="card">
        {rows.length === 0 ? (
          <Empty>
            {filtered ? 'No logins match.' : archived ? 'Nothing archived.' : <>No logins yet. <Link href="/team/vault/new">Add the first one</Link>.</>}
          </Empty>
        ) : (
          <div className="table-wrap">
            <table className="table vault-table">
              <thead>
                <tr><th>Credential</th><th>Client</th><th>Type</th><th>2FA</th><th>Last revealed</th></tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/team/vault/${c.id}`} className="item-title">{c.label}</Link>
                      {!c.everyone && <span className="badge badge--amber" style={{ marginLeft: 6 }} title="Not shared with the whole team">{c.access_count ? `Admins + ${c.access_count}` : 'Admins only'}</span>}
                      {(c.username || c.url) && <div className="small faint">{c.username ?? host(c.url!)}</div>}
                    </td>
                    <td>
                      {c.client_name ?? 'BeamX (our own)'}
                      {c.project_name && <div className="small faint">{c.project_name}</div>}
                    </td>
                    <td><span className={`badge badge--${categoryTone[c.category]}`}>{categoryShort[c.category]}</span></td>
                    <td>{c.has_totp ? <span className="badge badge--green">On</span> : <span className="badge badge--grey">Off</span>}</td>
                    <td className="small">
                      {c.last_revealed_at ? <>{c.last_revealed_by ?? 'Former user'} · {timeAgo(c.last_revealed_at)}</> : <span className="faint">Never revealed</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
