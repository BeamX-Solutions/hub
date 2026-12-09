import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton, SubmitButton } from '@/components/forms';
import { UptimeBadge } from '@/components/UptimeBadge';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientOptions } from '@/lib/clients';
import { fmtDateTime, fmtDayYear, timeAgo } from '@/lib/format';
import { fmtDuration, fmtPct, getMonitor, last30Days, outagesFor, recentChecks, uptimeFor } from '@/lib/uptime';
import { projectOptions } from '@/lib/vault';
import { manageMonitor } from '../actions';
import { MonitorForm } from '../parts';

export const metadata = { title: 'Site uptime' };

const minutesBetween = (a: Date, b: Date | null) => Math.round(((b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()) / 60000);

export default async function MonitorPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }>;
}) {
  const me = await staffPage();
  const id = Number((await params).id);
  const m = Number.isInteger(id) && id > 0 ? await getMonitor(id) : null;
  if (!m) notFound();
  const { saved } = await searchParams;
  const [clients, projects, checks, outages, up] = await Promise.all([
    clientOptions(), projectOptions(), recentChecks(m.id, 48), outagesFor(m.id), uptimeFor([m.id], last30Days()),
  ]);
  const u = up.get(m.id);
  const strip = [...checks].reverse();
  const maxMs = Math.max(500, ...strip.map((c) => c.ms ?? 0));
  const account = m.client_name ?? 'BeamX (our own)';
  const opForm = (op: string, label: string, ghost = true, confirm?: string) => (
    <ActionForm action={manageMonitor} reset={false} className="row">
      <input type="hidden" name="id" value={m.id} />
      <input type="hidden" name="op" value={op} />
      <SubmitButton className={ghost ? 'btn btn--ghost btn--sm' : 'btn btn--sm'} pending="Working…" confirm={confirm}>{label}</SubmitButton>
    </ActionForm>
  );

  return (
    <>
      <PageHead title={m.name} crumbs={<Link href="/team/uptime">Uptime</Link>} sub={[account, m.project_name].filter(Boolean).join(' · ')}>
        <UptimeBadge m={m} />
      </PageHead>
      {saved && <p className="notice" role="status" style={{ marginBottom: 14 }}>Saved. {m.last_checked_at ? '' : 'It will be checked in the next run, or use Check now.'}</p>}
      {m.status === 'down' && !m.paused_at && (
        <div className="notice notice--error" style={{ marginBottom: 14 }}>
          Down since {fmtDateTime(m.failing_since ?? new Date())} ({fmtDuration(minutesBetween(m.failing_since ?? new Date(), null))}). {m.last_error}
        </div>
      )}

      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Details</h2></div>
            <dl className="kv">
              <dt>Address</dt><dd><a href={m.url} target="_blank" rel="noreferrer noopener">{m.url}</a></dd>
              <dt>Looks for</dt><dd>{m.keyword ? <>&ldquo;{m.keyword}&rdquo; on the page</> : <span className="faint">Any working page</span>}</dd>
              <dt>Uptime</dt><dd>{fmtPct(u?.pct ?? null)} over 30 days{u && u.outages > 0 ? ` · ${u.outages} outage${u.outages === 1 ? '' : 's'}, ${fmtDuration(u.down_minutes)} in all` : ''}</dd>
              <dt>Last check</dt><dd>{m.last_checked_at ? <>{timeAgo(m.last_checked_at)}{m.last_ms != null && ` · ${m.last_ms} ms`}{m.last_error && m.status !== 'down' && <span className="small" style={{ color: 'var(--danger)' }}> · {m.last_error}</span>}</> : <span className="faint">Not checked yet</span>}</dd>
              <dt>SSL expires</dt><dd>{m.ssl_expires_on ? fmtDayYear(m.ssl_expires_on) : <span className="faint">{m.url.startsWith('https://') ? 'Read after the first good check' : 'Not an https address'}</span>}</dd>
              <dt>Client sees it</dt><dd>{m.client_id && m.visible_to_client ? 'Yes, in their portal and monthly report' : 'No'}</dd>
            </dl>
          </div>
          <div className="card">
            <div className="card__head"><h2>Last 4 hours</h2><span className="small faint">{checks.length} check{checks.length === 1 ? '' : 's'}</span></div>
            {strip.length === 0 ? <div className="empty">No checks yet.</div> : (
              <>
                <div className="checks-strip" role="img" aria-label={`${strip.filter((c) => !c.ok).length} failed of the last ${strip.length} checks`}>
                  {strip.map((c) => (
                    <span key={String(c.checked_at)} className={c.ok ? '' : 'is-bad'} style={{ height: `${Math.max(12, Math.round(((c.ms ?? 0) / maxMs) * 100))}%` }}
                      title={`${fmtDateTime(c.checked_at)}: ${c.ok ? `${c.ms} ms` : c.error}`} />
                  ))}
                </div>
                <div className="checks-strip__legend small faint"><span>{fmtDateTime(strip[0].checked_at)}</span><span>Bar height is response time</span><span>Now</span></div>
              </>
            )}
          </div>
          <div className="card">
            <div className="card__head"><h2>Edit</h2></div>
            <div className="card__body"><MonitorForm monitor={m} clients={clients} projects={projects} /></div>
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Check now</h2></div>
            <div className="card__body stack">
              <p className="small muted" style={{ margin: 0 }}>Runs a check straight away, e.g. after a fix. Results count like a scheduled check.</p>
              {opForm('check', 'Check now', false)}
            </div>
          </div>
          <div className="card">
            <div className="card__head"><h2>Outages</h2></div>
            {outages.length === 0 ? <div className="empty">None recorded.</div> : (
              <ul className="list">
                {outages.map((o) => (
                  <li key={o.id}>
                    <div className="row row--between">
                      <span>{fmtDateTime(o.started_at)}</span>
                      {o.ended_at ? <span className="small muted">{fmtDuration(minutesBetween(o.started_at, o.ended_at))}</span> : <span className="badge badge--red">Ongoing</span>}
                    </div>
                    {o.cause && <div className="small faint">{o.cause}</div>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <div className="card__head"><h2>{m.paused_at ? 'Paused' : 'Pause'}</h2></div>
            <div className="card__body stack">
              <p className="small muted" style={{ margin: 0 }}>
                {m.paused_at ? `Paused ${timeAgo(m.paused_at)}. No checks or alerts until it's resumed.` : 'During planned work or a migration: no checks, no alerts, and clients don’t see it.'}
              </p>
              {opForm(m.paused_at ? 'resume' : 'pause', m.paused_at ? 'Resume' : 'Pause monitoring', true, m.paused_at ? undefined : 'Pause checks? No downtime alerts until you resume.')}
              {me.isAdmin && (
                <ActionForm action={manageMonitor} reset={false} className="row">
                  <input type="hidden" name="id" value={m.id} />
                  <input type="hidden" name="op" value="delete" />
                  <ConfirmButton confirm="Stop monitoring and delete its history?">Delete</ConfirmButton>
                </ActionForm>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
