import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { clientFootprint, getClient } from '@/lib/clients';
import { deleteClientAction, updateClientAction } from '../../actions';
import { ClientFields } from '../../ClientFields';

export const metadata = { title: 'Edit client' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function EditClientPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ logo?: string }>;
}) {
  const me = await staffPage();
  const id = Number((await params).id);
  const client = Number.isInteger(id) ? await getClient(id) : null;
  if (!client) notFound();
  const { logo } = await searchParams;
  const f = me.isAdmin && client.status === 'archived' ? await clientFootprint(client.id) : null;
  const goes = f && [
    plural(f.projects, 'project'), plural(f.requests, 'request'), plural(f.tasks, 'task'), plural(f.users, 'portal user'),
    plural(f.credentials, 'Vault login'), plural(f.renewals, 'renewal'), plural(f.monitors, 'monitored site'),
    plural(f.plans, 'plan'), plural(f.drafts, 'draft invoice'),
  ].filter((s) => !s.startsWith('0 '));

  return (
    <div className="narrow-form">
      <PageHead title={`Edit ${client.name}`} crumbs={<><Link href="/team/clients">Clients</Link> / <Link href={`/team/clients/${client.id}`}>{client.name}</Link></>} />
      {logo === 'failed' && <p className="notice notice--error" role="alert"><span>The client was added, but the logo could not be uploaded. Try it again here.</span></p>}

      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card__body">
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
            <div className="row">
              <SubmitButton pending="Saving…">Save</SubmitButton>
              <Link href={`/team/clients/${client.id}`} className="btn btn--ghost">Back to client</Link>
            </div>
          </ActionForm>
        </div>
      </div>

      {me.isAdmin && (
        <div className="card card--danger" style={{ maxWidth: 720 }}>
          <div className="card__head"><h2>Delete client</h2></div>
          <div className="card__body">
            {client.status !== 'archived' ? (
              <p className="small muted">
                To delete a client, archive it first (Status → Archived, then Save). Archiving is usually enough: it blocks the
                client&apos;s sign-in and hides them from pickers, but keeps their history.
              </p>
            ) : f && f.kept_invoices > 0 ? (
              <p className="small muted">
                This client has {plural(f.kept_invoices, 'sent, paid or void invoice')}, which are kept for the books, so it
                can&apos;t be deleted. It stays archived.
              </p>
            ) : (
              <ActionForm action={deleteClientAction} reset={false}>
                <input type="hidden" name="id" value={client.id} />
                <p className="small">
                  This removes <strong>{client.name}</strong> for good
                  {goes && goes.length > 0 ? <>, along with {goes.join(', ')}</> : null}. Attached files and the logo are deleted too.
                  {f && f.wiki > 0 ? ` Their ${plural(f.wiki, 'wiki page')} stay${f.wiki === 1 ? 's' : ''}, no longer linked to a client.` : ''} This can&apos;t be undone.
                </p>
                <div className="field">
                  <label htmlFor="confirm">Type <strong>{client.name}</strong> to confirm</label>
                  <input id="confirm" name="confirm" required autoComplete="off" />
                </div>
                <div><SubmitButton className="btn btn--danger" pending="Deleting…">Delete client</SubmitButton></div>
              </ActionForm>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
