import 'server-only';
import { db } from './db';

export type Client = {
  id: number;
  name: string;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  website: string | null;
  notes: string | null;
  status: 'active' | 'paused' | 'archived';
  logo_path: string | null;
  /** A small copy of the logo as a data: URL (lib/logos.ts), or null. */
  logo_thumb: string | null;
  created_at: Date;
};
export type ClientSummary = Client & { open_requests: number; open_tasks: number; projects: number; users: number };

export type Project = {
  id: number;
  client_id: number | null; // null: one of BeamX's own projects
  name: string;
  url: string | null;
  hosting: string | null;
  repo_url: string | null;
  notes: string | null;
  status: 'active' | 'archived';
  created_at: Date;
};

export async function listClients(): Promise<ClientSummary[]> {
  return db()<ClientSummary[]>`
    select c.*,
      (select count(*)::int from requests r where r.client_id = c.id and r.status in ('new','accepted','in_progress','awaiting_client')) as open_requests,
      (select count(*)::int from tasks t where t.client_id = c.id and t.status <> 'done') as open_tasks,
      (select count(*)::int from projects p where p.client_id = c.id and p.status = 'active') as projects,
      (select count(*)::int from users u where u.client_id = c.id and u.active) as users
    from clients c
    order by (c.status = 'archived'), lower(c.name)`;
}

/** Id and name only, for pickers. Archived clients are left out. */
export async function clientOptions(): Promise<{ id: number; name: string }[]> {
  return db()<{ id: number; name: string }[]>`select id, name from clients where status <> 'archived' order by lower(name)`;
}

export async function getClient(id: number): Promise<Client | null> {
  const [row] = await db()<Client[]>`select * from clients where id = ${id}`;
  return row ?? null;
}

type ClientFields = Pick<Client, 'name' | 'contact_name' | 'contact_email' | 'phone' | 'website' | 'notes'>;

export async function createClient(c: ClientFields): Promise<number> {
  const [row] = await db()`
    insert into clients (name, contact_name, contact_email, phone, website, notes)
    values (${c.name}, ${c.contact_name}, ${c.contact_email}, ${c.phone}, ${c.website}, ${c.notes})
    returning id`;
  return row.id;
}

export async function updateClient(id: number, c: ClientFields & { status: Client['status'] }) {
  await db()`
    update clients set name = ${c.name}, contact_name = ${c.contact_name}, contact_email = ${c.contact_email},
      phone = ${c.phone}, website = ${c.website}, notes = ${c.notes}, status = ${c.status}
    where id = ${id}`;
}

/** What deleting a client would remove, for the confirmation on its edit page. */
export async function clientFootprint(id: number) {
  const [row] = await db()<{ projects: number; requests: number; tasks: number; users: number; credentials: number; renewals: number; monitors: number; plans: number; drafts: number; kept_invoices: number; wiki: number }[]>`
    select
      (select count(*)::int from projects where client_id = ${id}) as projects,
      (select count(*)::int from requests where client_id = ${id}) as requests,
      (select count(*)::int from tasks where client_id = ${id}) as tasks,
      (select count(*)::int from users where client_id = ${id}) as users,
      (select count(*)::int from credentials where client_id = ${id}) as credentials,
      (select count(*)::int from renewals where client_id = ${id}) as renewals,
      (select count(*)::int from monitors where client_id = ${id}) as monitors,
      (select count(*)::int from invoice_plans where client_id = ${id}) as plans,
      (select count(*)::int from invoices where client_id = ${id} and status = 'draft') as drafts,
      (select count(*)::int from invoices where client_id = ${id} and status <> 'draft') as kept_invoices,
      (select count(*)::int from wiki_pages where client_id = ${id}) as wiki`;
  return row;
}

/**
 * Deletes a client and everything that hangs off it (projects, requests, tasks, portal users, Vault logins, renewals,
 * sites, plans, draft invoices). Refused while it has sent, paid or void invoices: those are kept for the books.
 * Wiki pages about the client are kept, unlinked. Returns the stored files to remove afterwards.
 */
export async function deleteClient(id: number): Promise<{ error: string } | { files: string[] }> {
  return db().begin(async (sql) => {
    const [c] = await sql`select logo_path from clients where id = ${id} for update`;
    if (!c) return { error: 'That client no longer exists.' };
    const [inv] = await sql`select count(*)::int as n from invoices where client_id = ${id} and status <> 'draft'`;
    if (inv.n > 0) return { error: `This client has ${inv.n} sent, paid or void invoice${inv.n === 1 ? '' : 's'}, which are kept for the books. Keep the client archived instead.` };
    const files = await sql<{ storage_path: string }[]>`
      select a.storage_path from request_attachments a join requests r on r.id = a.request_id where r.client_id = ${id}`;
    await sql`delete from invoices where client_id = ${id} and status = 'draft'`;
    await sql`delete from clients where id = ${id}`;
    return { files: [...files.map((f) => f.storage_path), ...(c.logo_path ? [c.logo_path as string] : [])] };
  });
}

export async function listProjects(clientId: number, includeArchived = true): Promise<Project[]> {
  return db()<Project[]>`
    select * from projects where client_id = ${clientId} ${includeArchived ? db()`` : db()`and status = 'active'`}
    order by (status = 'archived'), lower(name)`;
}

export async function getProject(id: number): Promise<Project | null> {
  const [row] = await db()<Project[]>`select * from projects where id = ${id}`;
  return row ?? null;
}

type ProjectFields = Pick<Project, 'name' | 'url' | 'hosting' | 'repo_url' | 'notes'>;

/** Every project, for the Projects page: BeamX's own first, then by client; with plan progress and open tasks. */
export type ProjectSummary = Project & {
  client_name: string | null;
  client_archived: boolean;
  milestones_total: number;
  milestones_done: number;
  open_tasks: number;
  next_milestone: string | null;
  next_due_on: Date | null;
};

export async function listAllProjects(): Promise<ProjectSummary[]> {
  return db()<ProjectSummary[]>`
    select p.*, c.name as client_name, coalesce(c.status = 'archived', false) as client_archived,
      (select count(*)::int from milestones m where m.project_id = p.id) as milestones_total,
      (select count(*)::int from milestones m where m.project_id = p.id and m.completed_at is not null) as milestones_done,
      (select count(*)::int from tasks t where t.project_id = p.id and t.status <> 'done') as open_tasks,
      n.name as next_milestone, n.due_on as next_due_on
    from projects p
    left join clients c on c.id = p.client_id
    left join lateral (select m.name, m.due_on from milestones m where m.project_id = p.id and m.completed_at is null
                       order by m.position, m.id limit 1) n on true
    order by (p.status = 'archived'), (p.client_id is not null), lower(c.name), lower(p.name)`;
}

export async function createProject(clientId: number | null, p: ProjectFields): Promise<number> {
  const [row] = await db()`insert into projects (client_id, name, url, hosting, repo_url, notes)
             values (${clientId}, ${p.name}, ${p.url}, ${p.hosting}, ${p.repo_url}, ${p.notes}) returning id`;
  return row.id as number;
}

/**
 * Moves a project to another client, or to BeamX's own (null). Its tasks follow it, except tasks for a request, which
 * stay with the request's client and leave the project. Requests, Vault logins, renewals, sites and time entries of the
 * old client keep their client and lose the project link. Pending report suggestions on it take the new client.
 * Returns how many tasks moved and how many other things were unlinked.
 */
export async function moveProject(id: number, clientId: number | null): Promise<{ tasks: number; unlinked: number }> {
  return db().begin(async (sql) => {
    await sql`update projects set client_id = ${clientId} where id = ${id}`;
    const left = await sql`update tasks t set project_id = null, milestone_id = null, updated_at = now()
      from requests r where t.project_id = ${id} and r.id = t.request_id and r.client_id is distinct from ${clientId}
      returning t.id`;
    const moved = await sql`update tasks set client_id = ${clientId}, updated_at = now()
      where project_id = ${id} and client_id is distinct from ${clientId} returning id`;
    let unlinked = left.length;
    unlinked += (await sql`update requests set project_id = null where project_id = ${id} and client_id is distinct from ${clientId} returning id`).length;
    unlinked += (await sql`update credentials set project_id = null where project_id = ${id} and client_id is distinct from ${clientId} returning id`).length;
    unlinked += (await sql`update renewals set project_id = null where project_id = ${id} and client_id is distinct from ${clientId} returning id`).length;
    unlinked += (await sql`update monitors set project_id = null where project_id = ${id} and client_id is distinct from ${clientId} returning id`).length;
    unlinked += (await sql`update time_entries set project_id = null where project_id = ${id} and client_id is distinct from ${clientId} returning id`).length;
    await sql`update time_timers set project_id = null where project_id = ${id} and client_id is distinct from ${clientId}`;
    await sql`update report_suggestions set client_id = ${clientId} where project_id = ${id} and status = 'pending'`;
    return { tasks: moved.length, unlinked };
  });
}

export async function updateProject(id: number, p: ProjectFields & { status: Project['status'] }) {
  await db()`update projects set name = ${p.name}, url = ${p.url}, hosting = ${p.hosting}, repo_url = ${p.repo_url},
               notes = ${p.notes}, status = ${p.status} where id = ${id}`;
}
