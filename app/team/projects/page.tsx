import Link from 'next/link';
import { DueDate, Empty, PageHead } from '@/components/ui';
import { staffPage } from '@/lib/auth';
import { listAllProjects, type ProjectSummary } from '@/lib/clients';

export const metadata = { title: 'Projects' };

function ProjectTable({ projects }: { projects: ProjectSummary[] }) {
  return (
    <div className="table-wrap">
      <table className="table table--stack">
        <thead>
          <tr><th>Project</th><th>For</th><th>Plan</th><th>Next milestone</th><th>Open tasks</th></tr>
        </thead>
        <tbody>
          {projects.map((p) => {
            const plan = p.milestones_total ? `${p.milestones_done} of ${p.milestones_total} milestones done` : null;
            const owner = p.client_id
              ? <Link href={`/team/clients/${p.client_id}`}>{p.client_name}</Link>
              : <span className="badge badge--plain">BeamX (our own)</span>;
            return (
              <tr key={p.id}>
                <td>
                  <Link href={`/team/projects/${p.id}`} className="item-title">{p.name}</Link>
                  {p.url && <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{p.url.replace(/^https?:\/\//, '')}</div>}
                  {/* Phones show the other columns here instead (the table--stack columns are hidden there). */}
                  <div className="phone-only small" style={{ marginTop: 6 }}>
                    <div className="row" style={{ gap: 8 }}>{owner}{p.client_archived && <span className="faint">archived client</span>}</div>
                    <div className="faint" style={{ marginTop: 4 }}>
                      {[plan, p.next_milestone && `next: ${p.next_milestone}`, `${p.open_tasks} open task${p.open_tasks === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </td>
                <td>{owner}{p.client_archived && <div className="small faint">Archived client</div>}</td>
                <td className="muted">{plan ?? <span className="faint">No plan yet</span>}</td>
                <td>
                  {p.next_milestone
                    ? <>{p.next_milestone}{p.next_due_on && <div><DueDate due={p.next_due_on} /></div>}</>
                    : <span className="faint">{p.milestones_total ? 'All done' : '—'}</span>}
                </td>
                <td>{p.open_tasks || <span className="faint">0</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Every project, BeamX's own and each client's, with how far along its plan is. Only admins add projects. */
export default async function ProjectsPage() {
  const me = await staffPage();
  const all = await listAllProjects();
  const active = all.filter((p) => p.status === 'active');
  const archived = all.filter((p) => p.status === 'archived');

  return (
    <>
      <PageHead title="Projects" sub="BeamX's own projects and every client's, with their plans.">
        <Link href="/team/projects/templates" className="btn btn--ghost">Plan templates</Link>
        {me.isAdmin && <Link href="/team/projects/new" className="btn">Add project</Link>}
      </PageHead>
      <div className="card">
        {active.length === 0 ? (
          <Empty>
            No active projects.{' '}
            {me.isAdmin ? <Link href="/team/projects/new">Add the first one</Link> : 'An admin can add one'}.
          </Empty>
        ) : <ProjectTable projects={active} />}
      </div>
      {archived.length > 0 && (
        <details className="disclosure" style={{ marginTop: 16 }}>
          <summary><span className="btn btn--ghost btn--sm">Archived projects ({archived.length})</span></summary>
          <div className="card" style={{ marginTop: 8 }}><ProjectTable projects={archived} /></div>
        </details>
      )}
    </>
  );
}
