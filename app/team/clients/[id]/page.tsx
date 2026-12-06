import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Timeline } from '@/components/Timeline';
import { Empty, PageHead, PriorityBadge, RequestStatusBadge } from '@/components/ui';
import { UserRows } from '@/components/UserRows';
import { clientActivity } from '@/lib/activity';
import { getClient, listProjects, type Project } from '@/lib/clients';
import { timeAgo, todayISO } from '@/lib/format';
import { OPEN_REQUEST_STATUSES } from '@/lib/labels';
import { listRequestsForTeam } from '@/lib/requests';
import { listClientUsers } from '@/lib/users';
import { kindLabel, listRenewals } from '@/lib/renewals';
import { fmtPct, listMonitors } from '@/lib/uptime';
import { statusToken } from '@/lib/status';
import { siteUrl } from '@/lib/config';
import { PublicStatusLink } from '@/components/PublicStatusLink';
import { listPages } from '@/lib/wiki';
import { listPlans, perLabel } from '@/lib/plans';
import { fmtMoney } from '@/lib/format';
import { UptimeBadge } from '@/components/UptimeBadge';
import { timeTrackingOn } from '@/lib/settings';
import { clientMinutes, fmtDuration } from '@/lib/time';
import { countCredentials } from '@/lib/vault';
import { ExpiryBadge } from '../../renewals/parts';
import { inviteUser } from '../../people/actions';
import { createProjectAction, logWork, setClientPublicStatus, updateClientAction, updateProjectAction, viewAsClient } from '../actions';
import { ClientFields } from '../ClientFields';

function ProjectFields({ p }: { p?: Project }) {
  const id = (k: string) => `${k}-${p?.id ?? 'new'}`;
  return (
    <>
      <div className="fields2">
        <div className="field">
          <label htmlFor={id('name')}>Name</label>
          <input id={id('name')} name="name" required maxLength={80} defaultValue={p?.name} placeholder="e.g. Main website" />
        </div>
        <div className="field">
          <label htmlFor={id('url')}>Live URL</label>
          <input id={id('url')} name="url" defaultValue={p?.url ?? ''} placeholder="example.com" />
        </div>
      </div>
      <div className="fields2">
        <div className="field">
          <label htmlFor={id('hosting')}>Hosting</label>
          <input id={id('hosting')} name="hosting" maxLength={120} defaultValue={p?.hosting ?? ''} placeholder="e.g. Vercel + Supabase" />
        </div>
        <div className="field">
          <label htmlFor={id('repo')}>Repository</label>
          <input id={id('repo')} name="repo_url" defaultValue={p?.repo_url ?? ''} placeholder="github.com/…" />
        </div>
      </div>
      <div className="field">
        <label htmlFor={id('notes')}>Notes (team only)</label>
        <textarea id={id('notes')} name="notes" rows={3} defaultValue={p?.notes ?? ''} placeholder="DNS, how to deploy, gotchas…" />
      </div>
    </>
  );
}

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const client = Number.isInteger(id) ? await getClient(id) : null;
  if (!client) notFound();
  const monthStart = `${todayISO().slice(0, 7)}-01`;
  const [projects, users, requests, activity, logins, renewals, time, timeOn, sites, wiki, plans, token] = await Promise.all([
    listProjects(id), listClientUsers(id), listRequestsForTeam({ clientId: id, statuses: OPEN_REQUEST_STATUSES }),
    clientActivity(id, { visibleOnly: false, limit: 40 }), countCredentials(id), listRenewals({ clientId: id }), clientMinutes(id, monthStart, todayISO()), timeTrackingOn(), listMonitors({ clientId: id }), listPages({ clientId: id }), listPlans({ clientId: id }), statusToken(id),
  ]);

  return (
    <>
      <PageHead
        title={client.name}
        crumbs={<Link href="/team/clients">Clients</Link>}
        sub={[client.contact_name, client.contact_email, client.phone].filter(Boolean).join(' · ') || 'No contact details yet'}
      >
        {client.status !== 'active' && <span className="badge badge--amber">{client.status === 'paused' ? 'Paused' : 'Archived'}</span>}
        <Link href={`/team/requests/new?client=${client.id}`} className="btn btn--ghost">Log a request</Link>
        <Link href={`/team/tasks/new?client=${client.id}`} className="btn btn--ghost">New task</Link>
        <Link href={`/team/vault?client=${client.id}`} className="btn btn--ghost">Logins ({logins})</Link>
        <form action={viewAsClient}>
          <input type="hidden" name="clientId" value={client.id} />
          <button className="btn btn--ghost" title="See Hub the way this client's team sees it. Nothing can be changed from there.">View as client</button>
        </form>
      </PageHead>

      <div className="grid2">
        <div className="stack">
          <div className="card">
            <div className="card__head">
              <h2>Open requests</h2>
              <Link href={`/team/requests?view=all&client=${client.id}`} className="small">All requests</Link>
            </div>
            {requests.length === 0 ? <Empty>No open requests.</Empty> : (
              <ul className="list">
                {requests.map((r) => (
                  <li key={r.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/requests/${r.id}`} className="item-title">{r.title}</Link>
                      <div className="meta"><span>#{r.id}</span><span>updated {timeAgo(r.updated_at)}</span></div>
                    </div>
                    <PriorityBadge priority={r.priority} />
                    <RequestStatusBadge status={r.status} team />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card__head"><h2>Activity</h2></div>
            <div className="card__body" style={{ borderBottom: '1px solid var(--border)' }}>
              <ActionForm action={logWork} className="form">
                <input type="hidden" name="clientId" value={client.id} />
                <div className="row">
                  <input name="summary" required maxLength={300} placeholder="Log work done, e.g. Renewed SSL certificate" aria-label="Work done" className="grow" style={{ flex: 1, minWidth: 220 }} />
                  <SubmitButton className="btn btn--ghost" pending="Logging…">Log work</SubmitButton>
                </div>
                <input name="detail" maxLength={300} placeholder="Optional note, e.g. Routine maintenance" aria-label="Note" />
                <label className="check small"><input type="checkbox" name="visible" defaultChecked /> Show in the client&apos;s work log</label>
              </ActionForm>
            </div>
            <Timeline items={activity} linkBase="/team/requests" showVisibility />
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="card__head"><h2>Projects</h2></div>
            {projects.length > 0 && (
              <ul className="list">
                {projects.map((p) => (
                  <li key={p.id}>
                    <div className="row row--between">
                      <span className="item-title">{p.name}</span>
                      {p.status === 'archived' && <span className="badge">Archived</span>}
                    </div>
                    <div className="meta">
                      {p.url && <a href={p.url} target="_blank" rel="noreferrer">{p.url.replace(/^https?:\/\//, '')}</a>}
                      {p.hosting && <span>{p.hosting}</span>}
                      {p.repo_url && <a href={p.repo_url} target="_blank" rel="noreferrer">repo</a>}
                    </div>
                    {p.notes && <p className="small muted pre" style={{ marginTop: 4 }}>{p.notes}</p>}
                    <details className="disclosure" style={{ marginTop: 4 }}>
                      <summary className="small"><span className="btn btn--link">Edit</span></summary>
                      <ActionForm action={updateProjectAction} reset={false}>
                        <input type="hidden" name="id" value={p.id} />
                        <ProjectFields p={p} />
                        <div className="row">
                          <select name="status" defaultValue={p.status} className="select-sm" aria-label="Project status">
                            <option value="active">Active</option>
                            <option value="archived">Archived</option>
                          </select>
                          <SubmitButton className="btn btn--sm">Save project</SubmitButton>
                        </div>
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
            <div className="card__body" style={projects.length ? { borderTop: '1px solid var(--border)' } : undefined}>
              <details className="disclosure" open={projects.length === 0}>
                <summary><span className="btn btn--ghost btn--sm">Add a project</span></summary>
                <ActionForm action={createProjectAction}>
                  <input type="hidden" name="clientId" value={client.id} />
                  <ProjectFields />
                  <div><SubmitButton className="btn btn--sm" pending="Adding…">Add project</SubmitButton></div>
                </ActionForm>
              </details>
            </div>
          </div>

          {timeOn && (
          <div className="card">
            <div className="card__head"><h2>Time this month</h2><Link href={`/team/time/report?client=${client.id}&from=${monthStart}`} className="small">Report</Link></div>
            <div className="card__body row" style={{ gap: 28 }}>
              <div><div className="small muted">Total</div><div className="stat__value" style={{ fontSize: 22 }}>{fmtDuration(time.total)}</div></div>
              <div><div className="small muted">Billable</div><div className="stat__value" style={{ fontSize: 22, color: 'var(--accent)' }}>{fmtDuration(time.billable)}</div></div>
            </div>
          </div>
          )}

          <div className="card">
            <div className="card__head"><h2>Sites</h2><Link href={`/team/uptime/new?client=${client.id}`} className="small">Monitor a site</Link></div>
            {sites.length === 0 ? <div className="empty">No sites monitored. Add their website so the team hears when it goes down.</div> : (
              <ul className="list site-list">
                {sites.map((m) => (
                  <li key={m.id}>
                    <div className="grow">
                      <Link href={`/team/uptime/${m.id}`} className="item-title">{m.name}</Link>
                      <div className="meta"><span>{m.url.replace(/^https?:\/\//, '')}</span><span>{fmtPct(m.uptime)} over 30 days</span></div>
                    </div>
                    <UptimeBadge m={m} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {sites.some((m) => m.visible_to_client) && (
            <div className="card">
              <div className="card__head"><h2>Public status page</h2></div>
              <div className="card__body">
                <PublicStatusLink url={token ? `${siteUrl}/status/${token}` : null} action={setClientPublicStatus} clientId={client.id} audience="team" />
              </div>
            </div>
          )}

          <div className="card">
            <div className="card__head"><h2>Plans</h2><Link href={`/team/invoices/plans/new?client=${client.id}`} className="small">New plan</Link></div>
            {plans.length === 0 ? <div className="empty">No plan. Add their maintenance or hosting plan so Hub invoices it on time.</div> : (
              <ul className="list">
                {plans.map((p) => (
                  <li key={p.id} className="row row--between">
                    <Link href={`/team/invoices/plans/${p.id}`} className="item-title">{p.name}</Link>
                    <span className="small muted nowrap">{p.paused_at ? 'Paused' : `${fmtMoney(p.total)} ${perLabel[p.frequency]}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card__head"><h2>Wiki</h2><Link href={`/team/wiki/new?template=client&client=${client.id}&title=${encodeURIComponent(`${client.name} setup`)}`} className="small">New page</Link></div>
            {wiki.length === 0 ? <div className="empty">No notes yet. Write down how their site is hosted and deployed.</div> : (
              <ul className="list">
                {wiki.map((p) => <li key={p.id}><Link href={`/team/wiki/${p.id}`} className="item-title">{p.title}</Link>{p.section && <div className="meta"><span>{p.section}</span></div>}</li>)}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card__head"><h2>Renewals</h2><Link href={`/team/renewals/new?client=${client.id}`} className="small">Add</Link></div>
            {renewals.length === 0 ? <div className="empty">Nothing tracked. Add their domain, SSL and hosting.</div> : (
              <ul className="list">
                {renewals.map((r) => (
                  <li key={r.id} className="row row--between">
                    <div className="grow">
                      <Link href={`/team/renewals/${r.id}`} className="item-title">{r.name}</Link>
                      <div className="meta"><span>{kindLabel[r.kind]}</span>{r.provider && <span>{r.provider}</span>}</div>
                    </div>
                    <ExpiryBadge r={r} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <div className="card__head"><h2>Portal users</h2></div>
            <UserRows users={users} roles={['client_admin', 'client_member']} />
            <div className="card__body" style={{ borderTop: '1px solid var(--border)' }}>
              <details className="disclosure" open={users.length === 0}>
                <summary><span className="btn btn--ghost btn--sm">Invite a portal user</span></summary>
                <ActionForm action={inviteUser}>
                  <input type="hidden" name="clientId" value={client.id} />
                  <div className="fields2">
                    <div className="field">
                      <label htmlFor="inv-name">Name</label>
                      <input id="inv-name" name="name" required maxLength={80} defaultValue={users.length === 0 ? client.contact_name ?? '' : ''} />
                    </div>
                    <div className="field">
                      <label htmlFor="inv-email">Email</label>
                      <input id="inv-email" name="email" type="email" required defaultValue={users.length === 0 ? client.contact_email ?? '' : ''} />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="inv-role">Role</label>
                    <select id="inv-role" name="role" defaultValue={users.length === 0 ? 'client_admin' : 'client_member'}>
                      <option value="client_admin">Client admin: can also invite their colleagues</option>
                      <option value="client_member">Client member: requests and work log</option>
                    </select>
                  </div>
                  <div><SubmitButton className="btn btn--sm" pending="Inviting…">Send invite</SubmitButton></div>
                </ActionForm>
              </details>
            </div>
          </div>

          <div className="card">
            <div className="card__body">
              <details className="disclosure">
                <summary><span className="btn btn--link">Edit client details</span></summary>
                <ActionForm action={updateClientAction} reset={false}>
                  <input type="hidden" name="id" value={client.id} />
                  <ClientFields client={client} />
                  <div className="field">
                    <label htmlFor="status">Status</label>
                    <select id="status" name="status" defaultValue={client.status}>
                      <option value="active">Active</option>
                      <option value="paused">Paused (portal still works)</option>
                      <option value="archived">Archived (portal sign-in blocked)</option>
                    </select>
                  </div>
                  <div><SubmitButton pending="Saving…">Save</SubmitButton></div>
                </ActionForm>
              </details>
              {client.notes && <p className="small muted pre" style={{ marginTop: 10 }}><strong>Notes:</strong> {client.notes}</p>}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
