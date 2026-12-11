import Link from 'next/link';
import { ClientLogo } from '@/components/ClientLogo';
import { Empty, PageHead } from '@/components/ui';
import { listClients } from '@/lib/clients';

export const metadata = { title: 'Clients' };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const [clients, { deleted }] = await Promise.all([listClients(), searchParams]);
  return (
    <>
      <PageHead title="Clients" sub="Everyone we build for, host or maintain.">
        <Link href="/team/clients/new" className="btn">Add client</Link>
      </PageHead>
      {deleted && <p className="notice" role="status"><span>Client deleted.</span></p>}
      <div className="card">
        {clients.length === 0 ? (
          <Empty>No clients yet. <Link href="/team/clients/new">Add the first one</Link>.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr><th>Client</th><th>Contact</th><th>Open requests</th><th>Open tasks</th><th>Status</th></tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span className="client-name">
                        <ClientLogo client={c} size={28} />
                        <Link href={`/team/clients/${c.id}`} className="item-title">{c.name}</Link>
                      </span>
                      {/* Phones show the other columns here instead (the table--stack columns are hidden there). */}
                      <div className="phone-only small" style={{ marginTop: 6 }}>
                        {(c.contact_name || c.contact_email) && <div className="muted" style={{ overflowWrap: 'anywhere' }}>{[c.contact_name, c.contact_email].filter(Boolean).join(' · ')}</div>}
                        <div className="row" style={{ gap: 8, marginTop: 4 }}>
                          <span className="faint">{c.open_requests} open request{c.open_requests === 1 ? '' : 's'} · {c.open_tasks} open task{c.open_tasks === 1 ? '' : 's'}</span>
                          <span className={`badge ${c.status === 'active' ? 'badge--green' : c.status === 'paused' ? 'badge--amber' : 'badge--grey'}`}>
                            {c.status[0].toUpperCase() + c.status.slice(1)}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="muted">{[c.contact_name, c.contact_email].filter(Boolean).join(' · ') || <span className="faint">—</span>}</td>
                    <td>{c.open_requests || <span className="faint">0</span>}</td>
                    <td>{c.open_tasks || <span className="faint">0</span>}</td>
                    <td>
                      <span className={`badge ${c.status === 'active' ? 'badge--green' : c.status === 'paused' ? 'badge--amber' : 'badge--grey'}`}>
                        {c.status[0].toUpperCase() + c.status.slice(1)}
                      </span>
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
