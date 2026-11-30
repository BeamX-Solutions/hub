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
  created_at: Date;
};
export type ClientSummary = Client & { open_requests: number; open_tasks: number; projects: number; users: number };

export type Project = {
  id: number;
  client_id: number;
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

export async function createProject(clientId: number, p: ProjectFields) {
  await db()`insert into projects (client_id, name, url, hosting, repo_url, notes)
             values (${clientId}, ${p.name}, ${p.url}, ${p.hosting}, ${p.repo_url}, ${p.notes})`;
}

export async function updateProject(id: number, p: ProjectFields & { status: Project['status'] }) {
  await db()`update projects set name = ${p.name}, url = ${p.url}, hosting = ${p.hosting}, repo_url = ${p.repo_url},
               notes = ${p.notes}, status = ${p.status} where id = ${id}`;
}
