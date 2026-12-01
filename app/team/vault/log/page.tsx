import Link from 'next/link';
import { Empty, PageHead } from '@/components/ui';
import { adminPage } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { eventLabel, listEvents } from '@/lib/vault';

export const metadata = { title: 'Vault access log' };

export default async function VaultLogPage() {
  await adminPage();
  const events = await listEvents({ limit: 300 });
  return (
    <>
      <PageHead title="Vault access log" crumbs={<Link href="/team/vault">Vault</Link>}
        sub="Every reveal, 2FA code view and change in the vault, newest first. Admins only." />
      <div className="card">
        {events.length === 0 ? <Empty>Nothing logged yet.</Empty> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Login</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className="small nowrap">{fmtDateTime(e.created_at)}</td>
                    <td>{e.user_name ?? <span className="faint">Removed user</span>}</td>
                    <td className="small">{eventLabel[e.action].replace('this login', 'the login')}</td>
                    <td>{e.credential_id ? <Link href={`/team/vault/${e.credential_id}`}>{e.label}</Link> : <span className="faint">{e.label} (deleted)</span>}</td>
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
