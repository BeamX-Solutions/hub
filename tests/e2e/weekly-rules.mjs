// Weekly reports without Claude: saving a report reads its Backlog and Tasks sections into suggestions (new tasks,
// open tasks to mark done), "Check the report again" never brings back what was already decided, and "Add a task".
// Usage: node weekly-rules.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));
const [me] = await sql`select id, name from users where email = ${adminEmail}`;
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;

// Two open tasks: one the report says is finished, one already on the board that the backlog repeats.
const [finish] = await sql`insert into tasks (title, status, priority, assignee_id, client_id, created_by)
  values (${`Set up the staging server ${tag}`}, 'todo', 'normal', ${me.id}, ${acme.id}, ${me.id}) returning id`;
const [onBoard] = await sql`insert into tasks (title, status, priority, assignee_id, created_by)
  values (${`Renew the SSL certificate ${tag}`}, 'in_progress', 'normal', ${me.id}, ${me.id}) returning id`;
await sql`insert into task_assignees (task_id, user_id) values (${finish.id}, ${me.id}), (${onBoard.id}, ${me.id})`;

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const body = [
  '## Tasks', '',
  '### Acme Bakeries',
  `- Set up the **staging server** ${tag}, all working`,
  '- Fixed the checkout page', '',
  '## Backlog',
  `- Urgent: patch the Acme Bakery login form ${tag}`,
  '- What\'s next',
  '',
  '### Acme Bakeries',
  `- Deploy the new menu ${tag} before 2030-01-15`,
  `  - Check prices with the owner ${tag}`,
  `- Renew the SSL certificate ${tag} (in progress)`,
  '',
  '### BeamX website',
  `- Write the case study ${tag}`,
].join('\n');

let r = await staff.get('/team/weekly/new');
let x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body, week: today });
const id = x.loc?.match(/\/team\/weekly\/(\d+)/)?.[1];
t.check('report saved', !!id, x.loc || msg(x.html));
t.check('saving says what Hub found', x.loc?.includes('found=4'), x.loc);
r = await staff.get(x.loc);
t.check('the page says how many it found', r.html.includes('Hub found 4 possible updates'));

const sugg = await sql`select * from report_suggestions where report_id = ${id} and status = 'pending' order by id`;
const done = sugg.filter((s) => s.kind === 'complete_task');
const create = sugg.filter((s) => s.kind === 'create_task');
t.check('the finished line matches the open task', done.length === 1 && done[0].task_id === finish.id, JSON.stringify(done));
t.check('three backlog items become new tasks', create.length === 3, create.map((s) => s.title).join(' | '));
t.check('a backlog item already on the board is skipped', !create.some((s) => s.title.includes('SSL')));
t.check('the template placeholder is skipped', !create.some((s) => /what.?s next/i.test(s.title)));
t.check('nothing unmatched under Tasks becomes a suggestion', !sugg.some((s) => s.title.includes('checkout')));
const menu = create.find((s) => s.title.startsWith('Deploy the new menu'));
t.check('the date is read and taken out of the title', menu && menu.title === `Deploy the new menu ${tag}` && menu.due_on?.toISOString().slice(0, 10) === '2030-01-15', JSON.stringify(menu));
t.check('the client comes from the heading above (Acme Bakeries = Acme Bakery)', menu?.client_id === acme.id, String(menu?.client_id));
t.check('the sub-bullet becomes the details', menu?.detail?.includes(`Check prices with the owner ${tag}`));
t.check('assigned to the author', menu?.assignee_id === me.id);
const patch = create.find((s) => s.title.includes('patch the Acme Bakery login form'));
t.check('"Urgent" sets the priority', patch?.priority === 'urgent', patch?.priority);
t.check('a client named in a line with no heading is used', patch?.client_id === acme.id, String(patch?.client_id));
const study = create.find((s) => s.title.includes('case study'));
t.check('BeamX’s own work has no client', study && study.client_id === null, JSON.stringify(study));
t.check('Claude did not run', (await sql`select suggested_at from weekly_reports where id = ${id}`)[0].suggested_at === null);
t.check('nothing changed on the board yet', (await sql`select status from tasks where id = ${finish.id}`)[0].status === 'todo');

// apply two, dismiss one
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${menu.id}"`, { op: 'apply' });
t.check('apply: task created', x.loc?.includes('did=created'), x.loc || msg(x.html));
const [made] = await sql`select id, client_id, due_on from tasks where title = ${`Deploy the new menu ${tag}`}`;
t.check('the task has the client and due date', made?.client_id === acme.id && made.due_on?.toISOString().slice(0, 10) === '2030-01-15');
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${done[0].id}"`, { op: 'apply' });
t.check('apply: open task marked done', x.loc?.includes('did=done') && (await sql`select status from tasks where id = ${finish.id}`)[0].status === 'done', x.loc);
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${study.id}"`, { op: 'dismiss' });
t.check('dismiss', x.loc?.includes('did=dismissed'), x.loc);

// checking again keeps what is pending and never brings back what was decided
r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Check the report again', {});
t.check('check again', x.loc?.includes('did=checked&n=1'), x.loc || msg(x.html));
const after = await sql`select status, kind, title from report_suggestions where report_id = ${id}`;
const pend = after.filter((s) => s.status === 'pending');
t.check('only the undecided one is left to check', pend.length === 1 && pend[0].title.includes('patch the Acme Bakery login form'), JSON.stringify(pend));
t.check('applied and dismissed ones stay as a record', after.filter((s) => s.status !== 'pending').length === 3);

// editing the report reads it again
r = await staff.get(`/team/weekly/${id}/edit`);
x = await staff.submit(`/team/weekly/${id}/edit`, r.html, 'name="body"', { body: `${body}\n\n## Backlog\n- Order new business cards ${tag} by 3 March` });
t.check('edit saved and read again', x.loc?.includes('found=2'), x.loc || msg(x.html));
const [cards] = await sql`select due_on from report_suggestions where report_id = ${id} and title = ${`Order new business cards ${tag}`}`;
t.check('a day and month without a year is read', cards?.due_on?.toISOString().slice(5, 10) === '03-03', JSON.stringify(cards));

// add a task by hand
r = await staff.get(`/team/weekly/${id}`);
t.check('the page offers Add a task', r.html.includes('Add a task from this report'));
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Add task', { title: 'x', clientId: '', assigneeId: String(me.id), dueOn: '', priority: 'normal', detail: '' });
t.check('a too-short title is refused', /at least 3/.test(msg(x.html)), msg(x.html));
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Add task', {
  title: `Call the printer ${tag}`, clientId: String(acme.id), assigneeId: String(me.id), dueOn: '2030-02-01', priority: 'high', detail: 'About the menus',
});
t.check('task added', x.loc?.includes('did=created'), x.loc || msg(x.html));
const [hand] = await sql`select id, client_id, assignee_id, priority, show_to_client, description from tasks where title = ${`Call the printer ${tag}`}`;
t.check('it has what was entered', hand?.client_id === acme.id && hand.assignee_id === me.id && hand.priority === 'high' && hand.show_to_client === false, JSON.stringify(hand));
t.check('it says which report it came from', hand?.description.includes('About the menus') && hand.description.includes('weekly report'));
r = await staff.get(`/team/weekly/${id}`);
t.check('it is listed under Done from this report', r.html.includes(`/team/tasks/${hand?.id}`));
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Add task', { title: 'Bad assignee', assigneeId: '999999', clientId: '', dueOn: '', priority: 'normal', detail: '' });
t.check('an unknown assignee is refused', /active team member/.test(msg(x.html)), msg(x.html));

// ---- the page: a document to read, an editor to write in
t.check('the report reads as a document page', r.html.includes('doc-page'));
t.check('no "nothing to update" message', !r.html.includes('Nothing to update yet'));
r = await staff.get(`/team/weekly/${id}/edit`);
t.check('the edit page has the document editor, with the plain text box for browsers without JavaScript', r.html.includes('doc-editor') && /<textarea[^>]*name="body"/.test(r.html));

// ---- a report pasted from Word: numbered section names, a client on its own line, sentences instead of bullets
const [review] = await sql`insert into tasks (title, status, priority, assignee_id, created_by)
  values (${`Review the uptime alerts ${tag}`}, 'todo', 'normal', ${me.id}, ${me.id}) returning id`;
await sql`insert into task_assignees (task_id, user_id) values (${review.id}, ${me.id})`;
const wordBody = [
  'Weekly Report - 30 November', '', '1. Tasks', '', 'BeamX Hub',
  `Review the uptime alerts ${tag}: done, all fine.`, 'Built the invoicing system in the Zoho layout.', '',
  '2. Backlog', '', 'Acme Bakery', `Add online ordering ${tag}.`, `Acme Bakery menu update ${tag}`, '', 'BeamX Hub', `Write the release notes ${tag}`,
].join('\n');
const [word] = await sql`insert into weekly_reports (user_id, week_of, body)
  values (${me.id}, date_trunc('week', now())::date - 7, ${wordBody}) returning id`;
r = await staff.get(`/team/weekly/${word.id}`);
x = await staff.submit(`/team/weekly/${word.id}`, r.html, 'Check the report again', {});
t.check('Word-style report checked', x.loc?.includes('did=checked&n=4'), x.loc || msg(x.html));
const ws = await sql`select kind, title, client_id, task_id from report_suggestions where report_id = ${word.id} order by id`;
t.check('a sentence under "1. Tasks" matches the open task', ws.some((q) => q.kind === 'complete_task' && q.task_id === review.id), JSON.stringify(ws));
const ordering = ws.find((q) => q.title.startsWith('Add online ordering'));
t.check('a sentence under "2. Backlog" becomes a task, with the client from the line above', ordering?.client_id === acme.id && ordering.title === `Add online ordering ${tag}`, JSON.stringify(ordering));
const menuUpdate = ws.find((q) => q.title.startsWith('Acme Bakery menu update'));
t.check('a task that starts with a client name is a task, not a heading', menuUpdate?.kind === 'create_task' && menuUpdate.client_id === acme.id, JSON.stringify(menuUpdate));
t.check('the report title and the client lines are not tasks', !ws.some((q) => /Weekly Report|^BeamX Hub$|^Acme Bakery$/.test(q.title)));

// ---- headings from the editor: Heading 1 sections, Heading 2 clients
const docBody = `# Tasks\n\n## Acme Bakery\n\nAll done.\n\n# Backlog\n\n## Acme Bakeries\n\n- Photograph the new cakes ${tag}`;
const [docR] = await sql`insert into weekly_reports (user_id, week_of, body)
  values (${me.id}, date_trunc('week', now())::date - 14, ${docBody}) returning id`;
r = await staff.get(`/team/weekly/${docR.id}`);
x = await staff.submit(`/team/weekly/${docR.id}`, r.html, 'Check the report again', {});
const [cakes] = await sql`select client_id from report_suggestions where report_id = ${docR.id} and title = ${`Photograph the new cakes ${tag}`}`;
t.check('Heading 1 sections with Heading 2 clients are read', x.loc?.includes('n=1') && cakes?.client_id === acme.id, `${x.loc} ${JSON.stringify(cakes)}`);

await sql`delete from weekly_reports where id in (${word.id}, ${docR.id})`;
await sql`delete from tasks where id in (${finish.id}, ${onBoard.id}, ${review.id})`;
await sql.end();
t.done();
