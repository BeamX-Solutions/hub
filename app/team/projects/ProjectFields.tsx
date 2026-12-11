import type { Project } from '@/lib/clients';

/** The fields of the add-project and edit-project forms (client page and project page). */
export function ProjectFields({ p }: { p?: Project }) {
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
