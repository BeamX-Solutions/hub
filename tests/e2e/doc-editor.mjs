// The document editor on wiki pages and weekly reports: the pages offer it (with the plain text box for browsers without
// JavaScript), pages read as documents, and the Markdown the editor writes (escaped \* \_ \[, - [ ] steps) shows and
// is read correctly. The editor itself runs in the browser; these tests post the text box as it would.
// Usage: node doc-editor.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));

// ---- wiki
let r = await staff.get('/team/wiki/new');
t.check('new wiki page offers the document editor, with the plain text box underneath', r.html.includes('doc-editor') && /<textarea[^>]*name="body"/.test(r.html));
const body = [
  '## Steps', '',
  `Price is 5 \\* 3 for file\\_name\\_${tag}, and \\[\\[not a link\\]\\] stays as typed.`, '',
  '- [ ] Log in to the server',
  '- [x] Back up the database', '',
  `See [[Missing page ${tag}]].`, '', '&nbsp;', '',
].join('\n');
let x = await staff.submit('/team/wiki/new', r.html, 'name="body"', { title: `Editor page ${tag}`, section: '', clientId: '', body });
const pid = x.loc?.match(/\/team\/wiki\/(\d+)/)?.[1];
t.check('wiki page saved', !!pid, x.loc || msg(x.html));
r = await staff.get(`/team/wiki/${pid}`);
t.check('the page reads as a document', r.html.includes('doc-page'));
t.check('escaped characters show without backslashes', r.html.includes(`Price is 5 * 3 for file_name_${tag}`) && !r.html.includes('\\*'), r.html.match(/Price is[^<]*/)?.[0]);
t.check('escaped brackets are text, not a wiki link', r.html.includes('[[not a link]] stays as typed'));
t.check('a real wiki link still links', r.html.includes(`/team/wiki/new?title=${encodeURIComponent(`Missing page ${tag}`)}`));
t.check('an empty line saved as &nbsp; by an earlier editor is not shown', !r.html.includes('&amp;nbsp;'));
t.check('checklist steps show as numbered steps', /<ol>\s*<li>Log in to the server/.test(r.html) && r.html.includes('md-done'));
r = await staff.get(`/team/wiki/${pid}/edit`);
t.check('edit page has the editor and the saved text', r.html.includes('doc-editor') && r.html.includes('Log in to the server'));

// ---- weekly report: the editor's Markdown is read by the task rules
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
r = await staff.get('/team/weekly/new');
const report = `# Backlog\n\n- [ ] Fix the upload\\_limit bug ${tag}\n\n&nbsp;\n\n- Move 5 \\* 3 images ${tag}\n`;
x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body: report, week: today });
const rid = x.loc?.match(/\/team\/weekly\/(\d+)/)?.[1];
t.check('report saved', !!rid, x.loc || msg(x.html));
const titles = (await sql`select title from report_suggestions where report_id = ${rid} order by id`).map((s) => s.title);
t.check('a checklist step becomes a task suggestion', titles.includes(`Fix the upload_limit bug ${tag}`), titles.join(' | '));
t.check('an &nbsp; line is not a task', titles.length === 2, titles.join(' | '));
t.check('escaped characters are read as themselves', titles.includes(`Move 5 * 3 images ${tag}`), titles.join(' | '));

await sql`delete from weekly_reports where id = ${rid}`;
await sql`delete from wiki_pages where id = ${pid}`;
await sql.end();
t.done();
