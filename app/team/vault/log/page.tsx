import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { adminPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDateTime, timeAgo } from '@/lib/format';
import { eventLabel, listEvents } from '@/lib/vault';

export const metadata = { title: 'Vault access log' };

export default async function VaultLogPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const me = await adminPage();
  const { client } = await searchParams;
  const internal = client === 'internal';
  const clientId = !internal && /^\d+$/.test(client ?? '') ? Number(client) : null;
  const [events, clients] = await Promise.all([listEvents(me, { clientId, internal, limit: 300 }), clientOptions()]);
  return (
    <>
      <PageHead title="Access log" crumbs={<Link href="/team/vault">Vault</Link>} sub="Every reveal and change in the vault: who did it, and when. Admins only." />
      <form className="filters" action="/team/vault/log">
        <select name="client" defaultValue={client ?? ''} aria-label="Client">
          <option value="">All clients</option>
          <option value="internal">BeamX (our own)</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn btn--ghost btn--sm">Show</button>
      </form>
      <div className="card">
        {events.length === 0 ? <Empty>Nothing logged yet.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Person</th><th>Credential</th><th>Client</th><th>What</th><th>When</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td>{e.user_name ?? <span className="faint">Former user</span>}</td>
                    <td>{e.credential_id ? <Link href={`/team/vault/${e.credential_id}`} className="item-title">{e.label}</Link> : <span className="faint">{e.label} (deleted)</span>}</td>
                    <td>{e.client_name ?? (e.credential_id ? 'BeamX' : '—')}</td>
                    <td className="small muted">{eventLabel[e.action].replace(' this login', ' it')}</td>
                    <td className="small nowrap" title={fmtDateTime(e.created_at)}>{timeAgo(e.created_at)}</td>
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
