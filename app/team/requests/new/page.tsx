import Link from 'next/link';
import { FileField } from '@/components/FileField';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead, Steps } from '@/components/ui';
import { clientOptions, listProjects } from '@/lib/clients';
import { PRIORITIES, priorityLabel } from '@/lib/labels';
import { createRequestAsStaff } from '../actions';

export const metadata = { title: 'Log a request' };

export default async function NewTeamRequest({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const clients = await clientOptions();
  const selected = clients.find((c) => String(c.id) === client) ?? null;
  const projects = selected ? await listProjects(selected.id, false) : [];

  return (
    <div className="narrow-form">
      <PageHead title="Log a request" crumbs={<Link href="/team/requests">Requests</Link>}
        sub="For things clients ask by phone, WhatsApp or email." />
      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card__body">
          {clients.length > 0 && <Steps steps={['Client', 'Details']} current={selected ? 2 : 1} />}
          {clients.length === 0 ? (
            <p className="muted">Add a client first. <Link href="/team/clients/new">Add a client</Link></p>
          ) : !selected ? (
            <form className="form" method="get">
              <div className="field">
                <label htmlFor="client">Which client is this for?</label>
                <select id="client" name="client" required defaultValue="">
                  <option value="" disabled>Choose a client…</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div><button className="btn">Continue</button></div>
            </form>
          ) : (
            <ActionForm action={createRequestAsStaff} reset={false}>
              <input type="hidden" name="clientId" value={selected.id} />
              <p>For <strong>{selected.name}</strong> · <Link href="/team/requests/new" className="small">change</Link></p>
              <div className="field">
                <label htmlFor="title">Title</label>
                <input id="title" name="title" required maxLength={160} placeholder="e.g. Update prices on the menu page" />
              </div>
              <div className="field">
                <label htmlFor="body">Details</label>
                <textarea id="body" name="body" rows={6} placeholder="What they asked for, links, deadlines…" />
              </div>
              <FileField />
              <div className="fields2">
                <div className="field">
                  <label htmlFor="projectId">Project</label>
                  <select id="projectId" name="projectId" defaultValue="">
                    <option value="">Not specific to one project</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="priority">Priority</label>
                  <select id="priority" name="priority" defaultValue="normal">
                    {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel[p]}</option>)}
                  </select>
                </div>
              </div>
              <label className="check"><input type="checkbox" name="notify" defaultChecked /> Email the client that it has been logged</label>
              <div><SubmitButton pending="Saving…">Log request</SubmitButton></div>
            </ActionForm>
          )}
        </div>
      </div>
    </div>
  );
}
