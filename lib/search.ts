import 'server-only';
import { db } from './db';
import { searchPages } from './wiki';
import { canSee, type Viewer } from './vault';

// One search across the team side: requests (and their messages, internal notes included), tasks, clients, people,
// projects, invoices, renewals, uptime monitors, Vault logins and the wiki. Staff only: callers check the session.
// Plain ILIKE matching is plenty for a small agency's data. Vault matches use the label, address and username only,
// never anything encrypted.

export type Hit = { href: string; title: string; meta: string[]; snippet?: string | null };
export type Group = { key: string; label: string; hits: Hit[]; more: boolean };

const PER_GROUP = 8;

/** "…text around the match…", or null if the term isn't in the text. */
export function snippet(text: string | null | undefined, term: string, before = 60, after = 100): string | null {
  if (!text) return null;
  const at = text.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0) return null;
  const from = Math.max(0, at - before), to = Math.min(text.length, at + term.length + after);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ').trim()}${to < text.length ? '…' : ''}`;
}

export async function searchEverything(q: string, viewer: Viewer): Promise<{ term: string; groups: Group[] }> {
  const term = q.trim().replace(/\s+/g, ' ').slice(0, 100);
  if (term.length < 2 && !/^\d+$/.test(term)) return { term, groups: [] };
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  // "#42" or "42" also finds request 42 and task 42; "INV-117" or "117" finds that invoice.
  const num = /^#?\d{1,9}$/.test(term) ? Number(term.replace('#', '')) : -1;
  const sql = db();
  const take = PER_GROUP + 1;

  const [requests, tasks, clients, people, projects, invoices, renewals, monitors, logins, wiki] = await Promise.all([
    sql<{ id: number; title: string; status: string; client_name: string; body: string; message: string | null; internal: boolean | null }[]>`
      select r.id, r.title, r.status, c.name as client_name, r.body, m.body as message, m.internal
      from requests r join clients c on c.id = r.client_id
      left join lateral (
        select rc.body, rc.internal from request_comments rc where rc.request_id = r.id and rc.body ilike ${like}
        order by rc.created_at desc limit 1
      ) m on true
      where r.id = ${num} or r.title ilike ${like} or r.body ilike ${like} or m.body is not null
      order by (r.id = ${num}) desc, (r.title ilike ${like}) desc, r.updated_at desc limit ${take}`,
    sql<{ id: number; title: string; status: string; client_name: string | null; description: string; assignee_name: string | null }[]>`
      select t.id, t.title, t.status, c.name as client_name, t.description,
             (select string_agg(u.name, ', ' order by u.id <> t.assignee_id, u.name) from task_assignees ta join users u on u.id = ta.user_id where ta.task_id = t.id) as assignee_name
      from tasks t left join clients c on c.id = t.client_id
      where t.id = ${num} or t.title ilike ${like} or t.description ilike ${like}
      order by (t.id = ${num}) desc, (t.status = 'done'), (t.title ilike ${like}) desc, t.updated_at desc limit ${take}`,
    sql<{ id: number; name: string; status: string; contact_name: string | null; contact_email: string | null; website: string | null }[]>`
      select id, name, status, contact_name, contact_email, website from clients
      where name ilike ${like} or contact_name ilike ${like} or contact_email ilike ${like} or phone ilike ${like} or website ilike ${like}
      order by (status = 'archived'), (name ilike ${like}) desc, lower(name) limit ${take}`,
    sql<{ id: number; name: string; email: string; kind: string; client_id: number | null; client_name: string | null; active: boolean }[]>`
      select u.id, u.name, u.email, u.kind, u.client_id, c.name as client_name, u.active
      from users u left join clients c on c.id = u.client_id
      where u.name ilike ${like} or u.email ilike ${like}
      order by u.active desc, lower(u.name) limit ${take}`,
    sql<{ id: number; name: string; url: string | null; client_id: number | null; client_name: string | null; hosting: string | null }[]>`
      select p.id, p.name, p.url, p.client_id, c.name as client_name, p.hosting
      from projects p left join clients c on c.id = p.client_id
      where p.name ilike ${like} or p.url ilike ${like} or p.repo_url ilike ${like} or p.hosting ilike ${like}
      order by (p.status = 'archived'), lower(c.name) nulls first, lower(p.name) limit ${take}`,
    sql<{ id: number; number: string; status: string; client_name: string; item: string | null }[]>`
      select i.id, i.number, i.status, coalesce(c.name, i.bill_name) as client_name,
        (select it.description from invoice_items it where it.invoice_id = i.id and it.description ilike ${like} limit 1) as item
      from invoices i left join clients c on c.id = i.client_id
      where i.number ilike ${like} or (${num} > 0 and regexp_replace(i.number, '[^0-9]', '', 'g') = ${String(num)})
         or i.bill_name ilike ${like} or i.bill_email ilike ${like}
         or exists (select 1 from invoice_items it where it.invoice_id = i.id and it.description ilike ${like})
      order by i.issued_on desc, i.id desc limit ${take}`,
    sql<{ id: number; name: string; kind: string; provider: string | null; client_name: string | null; stopped: boolean }[]>`
      select r.id, r.name, r.kind, r.provider, c.name as client_name, (r.stopped_at is not null) as stopped
      from renewals r left join clients c on c.id = r.client_id
      where r.name ilike ${like} or r.provider ilike ${like}
      order by (r.stopped_at is not null), r.expires_on limit ${take}`,
    sql<{ id: number; name: string; url: string; status: string; client_name: string | null }[]>`
      select m.id, m.name, m.url, m.status, c.name as client_name
      from monitors m left join clients c on c.id = m.client_id
      where m.name ilike ${like} or m.url ilike ${like}
      order by lower(m.name) limit ${take}`,
    sql<{ id: number; label: string; url: string | null; username: string | null; client_name: string | null }[]>`
      select v.id, v.label, v.url, v.username, c.name as client_name
      from credentials v left join clients c on c.id = v.client_id
      where v.archived_at is null and ${canSee(sql, viewer, 'v')} and (v.label ilike ${like} or v.url ilike ${like} or v.username ilike ${like})
      order by lower(v.label) limit ${take}`,
    searchPages(term),
  ]);

  const group = (key: string, label: string, hits: Hit[]): Group => ({ key, label, hits: hits.slice(0, PER_GROUP), more: hits.length > PER_GROUP });
  const groups: Group[] = [
    group('requests', 'Requests', requests.map((r) => ({
      href: `/team/requests/${r.id}`, title: r.title, meta: [`#${r.id}`, r.client_name, r.status.replace('_', ' ')],
      snippet: snippet(r.body, term) ?? (r.message ? `${r.internal ? 'Internal note: ' : ''}${snippet(r.message, term)}` : null),
    }))),
    group('tasks', 'Tasks', tasks.map((t) => ({
      href: `/team/tasks/${t.id}`, title: t.title, meta: [t.client_name ?? 'Internal', t.status.replace('_', ' '), t.assignee_name ?? 'Unassigned'],
      snippet: snippet(t.description, term),
    }))),
    group('clients', 'Clients', clients.map((c) => ({
      href: `/team/clients/${c.id}`, title: c.name,
      meta: [c.contact_name, c.contact_email, c.website, c.status !== 'active' ? c.status : null].filter((x): x is string => !!x),
    }))),
    group('people', 'People', people.map((u) => ({
      href: u.client_id ? `/team/clients/${u.client_id}` : '/team/people', title: u.name,
      meta: [u.email, u.client_name ?? 'BeamX team', u.active ? null : 'paused'].filter((x): x is string => !!x),
    }))),
    group('projects', 'Projects', projects.map((p) => ({
      href: `/team/projects/${p.id}`, title: p.name, meta: [p.client_name ?? 'BeamX (our own)', p.url, p.hosting].filter((x): x is string => !!x),
    }))),
    group('invoices', 'Invoices', invoices.map((i) => ({
      href: `/team/invoices/${i.id}`, title: i.number, meta: [i.client_name, i.status], snippet: i.item,
    }))),
    group('renewals', 'Renewals', renewals.map((r) => ({
      href: `/team/renewals/${r.id}`, title: r.name, meta: [r.client_name ?? 'BeamX', r.kind, r.provider, r.stopped ? 'stopped' : null].filter((x): x is string => !!x),
    }))),
    group('uptime', 'Uptime', monitors.map((m) => ({
      href: `/team/uptime/${m.id}`, title: m.name, meta: [m.client_name ?? 'BeamX', m.url, m.status],
    }))),
    group('vault', 'Vault logins', logins.map((v) => ({
      href: `/team/vault/${v.id}`, title: v.label, meta: [v.client_name ?? 'BeamX', v.url, v.username].filter((x): x is string => !!x),
    }))),
    group('wiki', 'Wiki', wiki.map((w) => ({
      href: `/team/wiki/${w.id}`, title: w.title, meta: [w.section, w.client_name].filter((x): x is string => !!x), snippet: w.snippet,
    }))),
  ];
  return { term, groups: groups.filter((g) => g.hits.length > 0) };
}
