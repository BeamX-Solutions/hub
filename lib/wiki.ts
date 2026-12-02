import 'server-only';
import { db } from './db';

// Internal wiki: staff-only pages in simple Markdown (rendered by components/Markdown.tsx). Every save also writes a
// row to wiki_revisions. Not server actions: callers check the session first.

export type WikiPage = {
  id: number; title: string; body: string; section: string | null; client_id: number | null; client_name: string | null;
  pinned: boolean; version: number; created_at: Date; updated_at: Date; created_by_name: string | null; updated_by_name: string | null;
};
export type WikiListItem = Pick<WikiPage, 'id' | 'title' | 'section' | 'client_name' | 'pinned' | 'updated_at' | 'updated_by_name'>;

const SELECT = `select w.*, c.name as client_name, cu.name as created_by_name, uu.name as updated_by_name
  from wiki_pages w left join clients c on c.id = w.client_id
  left join users cu on cu.id = w.created_by left join users uu on uu.id = w.updated_by`;

export async function listPages(f: { clientId?: number } = {}): Promise<WikiListItem[]> {
  const sql = db();
  return sql<WikiListItem[]>`
    select w.id, w.title, w.section, c.name as client_name, w.pinned, w.updated_at, uu.name as updated_by_name
    from wiki_pages w left join clients c on c.id = w.client_id left join users uu on uu.id = w.updated_by
    ${f.clientId ? sql`where w.client_id = ${f.clientId}` : sql``}
    order by lower(coalesce(w.section, '')), lower(w.title)`;
}

export type SearchHit = WikiListItem & { snippet: string | null };

/** Title, section and body search. Title matches come first; each hit carries a short snippet around the match. */
export async function searchPages(q: string): Promise<SearchHit[]> {
  const term = q.trim().slice(0, 100);
  if (!term) return [];
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db()<(WikiListItem & { body: string; in_title: boolean })[]>`
    select w.id, w.title, w.section, c.name as client_name, w.pinned, w.updated_at, uu.name as updated_by_name, w.body,
      (w.title ilike ${like}) as in_title
    from wiki_pages w left join clients c on c.id = w.client_id left join users uu on uu.id = w.updated_by
    where w.title ilike ${like} or w.body ilike ${like} or w.section ilike ${like} or c.name ilike ${like}
    order by in_title desc, w.updated_at desc limit 50`;
  const lower = term.toLowerCase();
  return rows.map(({ body, in_title: _t, ...r }) => {
    const at = body.toLowerCase().indexOf(lower);
    if (at < 0) return { ...r, snippet: null };
    const from = Math.max(0, at - 70), to = Math.min(body.length, at + term.length + 90);
    return { ...r, snippet: `${from > 0 ? '…' : ''}${body.slice(from, to).replace(/\s+/g, ' ').trim()}${to < body.length ? '…' : ''}` };
  });
}

export async function getPage(id: number): Promise<WikiPage | null> {
  const sql = db();
  const [row] = await sql<WikiPage[]>`${sql.unsafe(SELECT)} where w.id = ${id}`;
  return row ?? null;
}

export async function pageIdByTitle(title: string, exceptId?: number): Promise<number | null> {
  const [row] = await db()`select id from wiki_pages where lower(title) = lower(${title}) ${exceptId ? db()`and id <> ${exceptId}` : db()``}`;
  return row?.id ?? null;
}

/** Lower-cased title → id, for resolving [[Page title]] links. */
export async function titleIndex(): Promise<Map<string, number>> {
  const rows = await db()<{ id: number; title: string }[]>`select id, title from wiki_pages`;
  return new Map(rows.map((r) => [r.title.toLowerCase(), r.id]));
}

export async function sections(): Promise<string[]> {
  const rows = await db()<{ section: string }[]>`select distinct section from wiki_pages where section is not null order by section`;
  return rows.map((r) => r.section);
}

export type PageInput = { title: string; body: string; section: string | null; clientId: number | null; pinned: boolean };

export async function createPage(p: PageInput, userId: number): Promise<number> {
  return db().begin(async (sql) => {
    const [row] = await sql`
      insert into wiki_pages (title, body, section, client_id, pinned, created_by, updated_by)
      values (${p.title}, ${p.body}, ${p.section}, ${p.clientId}, ${p.pinned}, ${userId}, ${userId}) returning id`;
    await sql`insert into wiki_revisions (page_id, title, body, edited_by) values (${row.id}, ${p.title}, ${p.body}, ${userId})`;
    return row.id as number;
  });
}

/**
 * Saves a page if nobody else saved it since `version` was loaded. Returns false on a clash.
 * A revision is only written when the title or text changed (not for a section or pin change).
 */
export async function updatePage(id: number, version: number, p: PageInput, userId: number): Promise<boolean> {
  return db().begin(async (sql) => {
    const [old] = await sql`select title, body from wiki_pages where id = ${id} and version = ${version} for update`;
    if (!old) return false;
    await sql`update wiki_pages set title = ${p.title}, body = ${p.body}, section = ${p.section}, client_id = ${p.clientId},
      pinned = ${p.pinned}, version = version + 1, updated_by = ${userId}, updated_at = now() where id = ${id}`;
    if (old.title !== p.title || old.body !== p.body) {
      await sql`insert into wiki_revisions (page_id, title, body, edited_by) values (${id}, ${p.title}, ${p.body}, ${userId})`;
    }
    return true;
  });
}

export async function setPinned(id: number, pinned: boolean) {
  await db()`update wiki_pages set pinned = ${pinned} where id = ${id}`;
}

export async function deletePage(id: number) {
  await db()`delete from wiki_pages where id = ${id}`;
}

export type Revision = { id: number; title: string; body: string; edited_by_name: string | null; created_at: Date };

export async function revisions(pageId: number): Promise<Omit<Revision, 'body'>[]> {
  return db()`select r.id, r.title, u.name as edited_by_name, r.created_at
    from wiki_revisions r left join users u on u.id = r.edited_by where r.page_id = ${pageId} order by r.created_at desc, r.id desc`;
}

export async function getRevision(pageId: number, revId: number): Promise<Revision | null> {
  const [row] = await db()<Revision[]>`select r.id, r.title, r.body, u.name as edited_by_name, r.created_at
    from wiki_revisions r left join users u on u.id = r.edited_by where r.page_id = ${pageId} and r.id = ${revId}`;
  return row ?? null;
}

/** Starting text for a new page. */
export const TEMPLATES: Record<string, { label: string; title: string; section: string; body: string }> = {
  sop: {
    label: 'Step-by-step procedure (SOP)', title: '', section: 'Procedures',
    body: `## What this is for\nOne or two sentences on when to use this.\n\n## Before you start\n- Access you need (find logins in the Vault, never here)\n- Anything to check first\n\n## Steps\n- [ ] First step\n- [ ] Second step\n- [ ] Third step\n\n## When it goes wrong\n- Problem: what to do\n\n## Related\n- [[Another page]]\n`,
  },
  client: {
    label: 'Client setup notes', title: '', section: 'Clients',
    body: `## Overview\nWhat we built and host for them.\n\n## Hosting and domains\n- Hosting: \n- Domain registrar: \n- DNS: \n\n## How to deploy\n- [ ] Step\n\n## Contacts\n- Main contact: \n\n## Gotchas\n- \n\nLogins are in the Vault.\n`,
  },
};
