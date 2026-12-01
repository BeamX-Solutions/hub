import Link from 'next/link';
import { FileField } from '@/components/FileField';
import { ActionForm, SubmitButton } from '@/components/forms';
import { PageHead } from '@/components/ui';
import { clientPage } from '@/lib/auth';
import { listProjects } from '@/lib/clients';
import { submitRequest } from '../../actions';

export const metadata = { title: 'New request' };

export default async function NewPortalRequest() {
  const me = await clientPage();
  const projects = await listProjects(me.clientId, false);
  return (
    <div className="narrow-form">
      <PageHead title="New request" crumbs={<Link href="/portal/requests">Requests</Link>}
        sub="Tell us what you need. The BeamX team is notified straight away and you can follow progress here." />
      <div className="card" style={{ maxWidth: 720 }}>
        <div className="card__body">
          <ActionForm action={submitRequest} reset={false}>
            <div className="field">
              <label htmlFor="title">What do you need?</label>
              <input id="title" name="title" required maxLength={160} placeholder="e.g. Add our new branch address to the website" autoFocus />
            </div>
            <div className="field">
              <label htmlFor="body">Details</label>
              <textarea id="body" name="body" rows={7} placeholder="Include links, the exact text to use, deadlines, and anything else that helps." />
              <span className="hint">Need to send files? Share a Google Drive or Dropbox link here for now.</span>
            </div>
              <FileField />
            <div className="fields2">
              {projects.length > 0 && (
                <div className="field">
                  <label htmlFor="projectId">Which site or app?</label>
                  <select id="projectId" name="projectId" defaultValue={projects.length === 1 ? projects[0].id : ''}>
                    <option value="">Not sure / general</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              )}
              <div className="field">
                <label htmlFor="priority">How urgent is it?</label>
                <select id="priority" name="priority" defaultValue="normal">
                  <option value="low">Low: whenever you can</option>
                  <option value="normal">Normal</option>
                  <option value="high">High: soon please</option>
                  <option value="urgent">Urgent: something is broken</option>
                </select>
              </div>
            </div>
            <div><SubmitButton pending="Sending…">Send request</SubmitButton></div>
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
