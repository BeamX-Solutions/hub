// Adds the starter wiki pages in scripts/wiki-pages.md. Pages whose title already exists are skipped, so it is
// safe to run again. Optionally credits the pages to a team member.
// Usage: npm run seed-wiki            (or: npm run seed-wiki -- you@beamxsolutions.com)
import postgres from 'postgres';
import { readFileSync } from 'node:fs';
import { connect } from './env.mjs';

const pages = readFileSync(new URL('./wiki-pages.md', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
  .split(/^=== /m).filter((s) => s.trim())
  .map((chunk) => {
    const [head, ...rest] = chunk.split('\n');
    const [title, section, flag] = head.split('|').map((s) => s.trim());
    return { title, section: section || null, pinned: flag === 'pinned', body: rest.join('\n').trim() + '\n' };
  });

const sql = connect(postgres);
const email = process.argv[2];
let author = null;
if (email) {
  const [u] = await sql`select id from users where lower(email) = ${email.toLowerCase()} and kind = 'staff'`;
  if (!u) { console.error(`No team member with the email ${email}.`); await sql.end(); process.exit(1); }
  author = u.id;
}

let added = 0;
for (const p of pages) {
  const done = await sql.begin(async (tx) => {
    const [exists] = await tx`select id from wiki_pages where lower(title) = lower(${p.title})`;
    if (exists) return false;
    const [row] = await tx`insert into wiki_pages (title, body, section, pinned, created_by, updated_by)
      values (${p.title}, ${p.body}, ${p.section}, ${p.pinned}, ${author}, ${author}) returning id`;
    await tx`insert into wiki_revisions (page_id, title, body, edited_by) values (${row.id}, ${p.title}, ${p.body}, ${author})`;
    return true;
  });
  console.log(`${done ? 'added  ' : 'skipped'}  ${p.title}`);
  if (done) added++;
}
console.log(`\n${added} page(s) added, ${pages.length - added} already there.`);
await sql.end();
