import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { listClients } from '@/lib/clients';

export const metadata = { title: 'Clients' };

export default async function ClientsPage() {
  const clients = await listClients();
  return (
    <>
      <PageHead title="Clients" sub="Everyone we build for, host or maintain.">
        <Link href="/team/clients/new" className="btn">Add client</Link>
      </PageHead>
      <div className="card">
        {clients.length === 0 ? (
          <Empty>No clients yet. <Link href="/team/clients/new">Add the first one</Link>.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Client</th><th>Open requests</th><th>Open tasks</th><th>Projects</th><th>Portal users</th><th>Status</th></tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/team/clients/${c.id}`} className="item-title">{c.name}</Link>
                      {c.contact_name && <div className="small faint">{c.contact_name}</div>}
                    </td>
                    <td>{c.open_requests || <span className="faint">0</span>}</td>
                    <td>{c.open_tasks || <span className="faint">0</span>}</td>
                    <td>{c.projects}</td>
                    <td>{c.users}</td>
                    <td>
                      <span className={`badge ${c.status === 'active' ? 'badge--green' : c.status === 'paused' ? 'badge--amber' : ''}`}>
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
