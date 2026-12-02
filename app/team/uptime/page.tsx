import Link from 'next/link';
import { UptimeBadge } from '@/components/UptimeBadge';
import { Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { siteUrl } from '@/lib/config';
import { fmtDayYear, timeAgo } from '@/lib/format';
import { fmtPct, lastRunAt, listMonitors } from '@/lib/uptime';

export const metadata = { title: 'Uptime' };

const daysTo = (d: Date) => Math.floor((new Date(d).getTime() - Date.now()) / 864e5);

export default async function UptimePage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const me = await staffPage();
  const { deleted } = await searchParams;
  const [rows, lastRun] = await Promise.all([listMonitors(), lastRunAt()]);
  const active = rows.filter((r) => !r.paused_at);
  const down = active.filter((r) => r.status === 'down');
  // Checks run every 5 minutes; nothing for 15 means the scheduler isn't calling Hub.
  const stalled = active.length > 0 && (!lastRun || Date.now() - new Date(lastRun).getTime() > 15 * 60e3);

  return (
    <>
      <PageHead title="Uptime" sub="Hub checks each site every 5 minutes. The team gets an email when one goes down and when it's back.">
        <Link href="/team/uptime/new" className="btn">Monitor a site</Link>
      </PageHead>

      {deleted && <p className="notice" role="status" style={{ marginBottom: 14 }}>Site removed from monitoring.</p>}
      {stalled && (
        <div className="notice notice--warn" style={{ marginBottom: 14 }}>
          <strong>Checks aren&rsquo;t running.</strong> {lastRun ? `The last check was ${timeAgo(lastRun)}.` : 'No site has been checked yet.'}{' '}
          {me.isAdmin
            ? <>In cron-job.org, call <code>{siteUrl}/api/cron/uptime</code> every 5 minutes with the header <code>Authorization: Bearer</code> followed by your <code>CRON_SECRET</code>.</>
            : 'Ask an admin to check the cron-job.org setup.'}
        </div>
      )}

      {rows.length > 0 && (
        <div className="stats">
          <div className="card stat"><div className="muted">Up</div><div className="stat__value">{active.length - down.length}</div></div>
          <div className={`card stat ${down.length ? 'stat--red' : ''}`}><div className="muted">Down</div><div className="stat__value">{down.length}</div></div>
          <div className="card stat"><div className="muted">Paused</div><div className="stat__value">{rows.length - active.length}</div></div>
        </div>
      )}

      <div className="card">
        {rows.length === 0 ? (
          <Empty>No sites monitored yet. <Link href="/team/uptime/new">Add the first one</Link>, e.g. a client&rsquo;s website.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Status</th><th>Site</th><th>Account</th><th className="num">Uptime (30 days)</th><th className="num">Response</th><th>SSL expires</th><th>Checked</th></tr></thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td><UptimeBadge m={m} /></td>
                    <td>
                      <Link href={`/team/uptime/${m.id}`} className="item-title">{m.name}</Link>
                      <div className="small faint">{m.url.replace(/^https?:\/\//, '')}</div>
                      {m.status === 'down' && !m.paused_at && m.last_error && <div className="small" style={{ color: 'var(--danger)' }}>{m.last_error}</div>}
                    </td>
                    <td className="small">{m.client_name ?? <span className="badge badge--plain badge--blue">BeamX</span>}</td>
                    <td className="num">{fmtPct(m.uptime)}</td>
                    <td className="num small">{m.last_ms != null ? `${m.last_ms} ms` : <span className="faint">–</span>}</td>
                    <td className="small nowrap">
                      {m.ssl_expires_on
                        ? <span style={daysTo(m.ssl_expires_on) <= 14 ? { color: 'var(--danger)' } : undefined}>{fmtDayYear(m.ssl_expires_on)}</span>
                        : <span className="faint">–</span>}
                    </td>
                    <td className="small faint nowrap">{m.last_checked_at ? timeAgo(m.last_checked_at) : 'Not yet'}</td>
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
