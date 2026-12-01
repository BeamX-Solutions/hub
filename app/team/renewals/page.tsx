import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { clientOptions } from '@/lib/clients';
import { fmtMoney } from '@/lib/format';
import { KINDS, kindLabel, listRenewals, type Kind, type Renewal } from '@/lib/renewals';
import { ExpiryBadge, RenewForm } from './parts';

export const metadata = { title: 'Renewals' };

type Search = { client?: string; kind?: string; view?: string; deleted?: string };

function Rows({ rows, stopped }: { rows: Renewal[]; stopped: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table renewals-table">
        <thead>
          <tr><th>Renewal</th><th>Account</th><th>Expires</th><th>Provider</th><th>Cost</th>{!stopped && <th><span className="sr-only">Renew</span></th>}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <Link href={`/team/renewals/${r.id}`} className="item-title">{r.name}</Link>
                <div className="meta"><span>{kindLabel[r.kind]}</span>{r.auto_renew && <span>Auto-renews</span>}</div>
              </td>
              <td>
                {r.client_name ?? <span className="badge badge--plain badge--blue">BeamX</span>}
                {r.project_name && <div className="small faint">{r.project_name}</div>}
              </td>
              <td><ExpiryBadge r={r} stopped={stopped} /></td>
              <td className="small">{r.provider ?? <span className="faint">–</span>}</td>
              <td className="small nowrap">{r.cost ? fmtMoney(r.cost, r.currency) : <span className="faint">–</span>}</td>
              {!stopped && <td><RenewForm r={r} compact /></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function RenewalsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const stopped = sp.view === 'stopped';
  const internal = sp.client === 'internal';
  const clientId = !internal && /^\d+$/.test(sp.client ?? '') ? Number(sp.client) : null;
  const kind = (KINDS as readonly string[]).includes(sp.kind ?? '') ? (sp.kind as Kind) : null;
  const [rows, clients] = await Promise.all([listRenewals({ clientId, internal, kind, stopped }), clientOptions()]);

  const groups = stopped
    ? [{ title: 'No longer tracked', rows }]
    : [
        { title: 'Overdue', rows: rows.filter((r) => r.days_left < 0) },
        { title: 'Next 30 days', rows: rows.filter((r) => r.days_left >= 0 && r.days_left <= 30) },
        { title: 'Later', rows: rows.filter((r) => r.days_left > 30) },
      ].filter((g) => g.rows.length);
  const filtered = !!(clientId || internal || kind);
  const keep = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(sp.client && { client: sp.client }), ...(kind && { kind }), ...extra }).toString();
    return p ? `/team/renewals?${p}` : '/team/renewals';
  };

  return (
    <>
      <PageHead title="Renewals" sub="Domains, SSL, hosting and anything else that expires. The team gets an email 30, 14, 7 and 1 day before.">
        <Link href={clientId ? `/team/renewals/new?client=${clientId}` : '/team/renewals/new'} className="btn">Add renewal</Link>
      </PageHead>

      {sp.deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Renewal deleted.</p>}

      <nav className="tabs" aria-label="Tracked or stopped">
        <Link href={keep({})} className="tab" aria-current={!stopped ? 'page' : undefined}>Tracked</Link>
        <Link href={keep({ view: 'stopped' })} className="tab" aria-current={stopped ? 'page' : undefined}>Stopped</Link>
      </nav>

      <form className="filters" action="/team/renewals">
        {stopped && <input type="hidden" name="view" value="stopped" />}
        <select name="client" defaultValue={sp.client ?? ''} aria-label="Client">
          <option value="">All accounts</option>
          <option value="internal">BeamX (our own)</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="kind" defaultValue={kind ?? ''} aria-label="Kind">
          <option value="">Everything</option>
          {KINDS.map((k) => <option key={k} value={k}>{kindLabel[k]}</option>)}
        </select>
        <button className="btn btn--ghost btn--sm">Filter</button>
        {filtered && <Link href={stopped ? '/team/renewals?view=stopped' : '/team/renewals'} className="small">Clear</Link>}
      </form>

      {groups.length === 0 ? (
        <div className="card">
          <Empty>
            {filtered ? 'Nothing matches.' : stopped ? 'Nothing stopped.' : <>Nothing tracked yet. <Link href="/team/renewals/new">Add the first renewal</Link>, e.g. a client&rsquo;s domain.</>}
          </Empty>
        </div>
      ) : (
        <div className="stack">
          {groups.map((g) => (
            <div className="card" key={g.title}>
              <div className="card__head"><h2>{g.title}</h2><span className="small faint">{g.rows.length}</span></div>
              <Rows rows={g.rows} stopped={stopped} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
