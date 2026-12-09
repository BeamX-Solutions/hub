// Weekly reports: writing one (with a draft from Hub), and Claude's suggestions, which change nothing until a person
// applies them. The Claude API is played by the runner's fake website.
// Usage: node weekly.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { browser, inviteClient, makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const fake = process.env.E2E_FAKE_SITE;
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const claude = (next) => fetch(`${fake}/anthropic/next`, { method: 'POST', body: JSON.stringify(next) });
const lastClaude = async () => (await fetch(`${fake}/anthropic/last`)).json();

const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));
const [me] = await sql`select id, name from users where email = ${adminEmail}`;
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;

// ---- the list, and the sidebar nudge
let r = await staff.get('/team/weekly');
t.check('weekly reports page loads', r.status === 200 && r.html.includes('Weekly reports'), String(r.status));
t.check('it offers to write this week’s report', r.html.includes('Write this week’s report') || r.html.includes('Write this week&rsquo;s report'));
t.check('sidebar marks this week’s report as due', r.html.includes('nav-link__live--due'));
t.check('the new admin is listed as not written yet', r.html.includes(me.name));

// ---- an open task of mine shows in the draft's backlog
r = await staff.get('/team/tasks/new');
await staff.submit('/team/tasks/new', r.html, 'name="title"', {
  title: `Zz weekly open task ${tag}`, description: '', status: 'todo', priority: 'normal', dueOn: '', assigneeId: String(me.id),
  clientId: String(acme.id), requestId: '', showToClient: 'on',
});
const [task] = await sql`select id from tasks where title = ${`Zz weekly open task ${tag}`}`;
t.check('test task created', !!task);

r = await staff.get('/team/weekly/new');
t.check('new report form loads', r.status === 200 && r.html.includes('name="body"'), String(r.status));
t.check('draft from Hub lists my open task under the backlog', /## Backlog[\s\S]*Zz weekly open task/.test(r.html));
t.check('draft says Hub started it', r.html.includes('Hub started this'));

// ---- saving
let x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body: 'Notes', week: '' });
t.check('no week: refused', /Pick the week/.test(msg(x.html)), msg(x.html));
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body: 'Notes\npassword: Hunter22!x', week: today });
t.check('a pasted password is refused', /Vault/.test(msg(x.html)), msg(x.html));
x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body: '   ', week: today });
t.check('an empty report is refused', /Write your report/.test(msg(x.html)), msg(x.html));
const future = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body: 'Next fortnight', week: future });
t.check('a week that hasn’t started is refused', /hasn’t started/.test(msg(x.html)), msg(x.html));

const body = `## Tasks\n\n### Acme Bakery\n- Finished the open task ${tag}\n- Fixed the **checkout** page\n\n## Backlog\n- Deploy the new menu ${tag} by 20 December`;
x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body, week: today });
const id = x.loc.match(/\/team\/weekly\/(\d+)/)?.[1];
t.check('report saved', !!id, x.loc || msg(x.html));
const [row] = await sql`select week_of, extract(isodow from week_of)::int as dow from weekly_reports where id = ${id}`;
t.check('saved as that week’s Monday', row?.dow === 1, JSON.stringify(row));

r = await staff.get('/team/weekly/new');
t.check('writing again for the same week opens the edit form', r.status === 307 && r.loc?.includes(`/team/weekly/${id}/edit`), `${r.status} ${r.loc}`);
r = await staff.get('/team/weekly');
t.check('sidebar nudge gone once written', !r.html.includes('nav-link__live--due'));
t.check('list links to the report', r.html.includes(`/team/weekly/${id}`));

r = await staff.get(`/team/weekly/${id}`);
t.check('report page renders the Markdown', r.html.includes('<strong>checkout</strong>') && r.html.includes('<h4>Acme Bakery</h4>'));
t.check('report page offers Claude suggestions', r.html.includes('Suggest updates with Claude'));

// ---- edit
r = await staff.get(`/team/weekly/${id}/edit`);
x = await staff.submit(`/team/weekly/${id}/edit`, r.html, 'name="body"', { body: `${body}\n- Edited line ${tag}` });
t.check('edit saved', x.loc?.includes(`/team/weekly/${id}`), x.loc || msg(x.html));
r = await staff.get(`/team/weekly/${id}`);
t.check('edit shows', r.html.includes(`Edited line ${tag}`));

// ---- Claude's suggestions: good ids kept, bad ones cleared or dropped
const due = `${today.slice(0, 4)}-12-20`;
const s = (o) => ({ detail: '', reason: '', client_id: null, task_id: null, assignee_id: null, due_on: null, priority: 'normal', ...o });
await claude({ text: JSON.stringify({ suggestions: [
  s({ kind: 'complete_task', title: 'x', task_id: task.id, reason: `Finished the open task ${tag}` }),
  s({ kind: 'create_task', title: `Deploy the new menu ${tag}`, detail: 'From the backlog', client_id: acme.id, assignee_id: me.id, due_on: due, priority: 'high', reason: 'Deploy the new menu' }),
  s({ kind: 'log_work', title: `Fixed the checkout page ${tag}.`, client_id: acme.id, reason: 'Fixed the checkout page' }),
  s({ kind: 'complete_task', title: 'Nope', task_id: 999999 }),
  s({ kind: 'log_work', title: 'Internal work', client_id: null }),
  s({ kind: 'create_task', title: `Zz ghost client ${tag}`, client_id: 999999, assignee_id: 999999, due_on: 'soon' }),
] }) });
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Suggest updates with Claude', {});
t.check('Claude suggested 4 changes (2 bad ones dropped)', /suggested 4 changes/.test(msg(x.html)), msg(x.html));
const sent = await lastClaude();
t.check('request uses Opus 5.5 with structured output', sent.body?.model === 'claude-opus-5-5' && sent.body?.output_config?.format?.type === 'json_schema', JSON.stringify(sent.body?.output_config));
t.check('request asks for server-side fallbacks', sent.body?.fallbacks === 'default' && sent.headers?.beta?.includes('server-side-fallback'), sent.headers?.beta);
const prompt = JSON.stringify(sent.body?.messages ?? []);
t.check('request carries the report, clients, team and open tasks', prompt.includes(`Edited line ${tag}`) && prompt.includes('Acme Bakery') && prompt.includes(me.name) && prompt.includes(`Zz weekly open task ${tag}`));

const sugg = await sql`select id, kind, client_id, assignee_id, due_on, status from report_suggestions where report_id = ${id} order by id`;
const ghost = sugg.find((q) => q.kind === 'create_task' && q.client_id === null);
t.check('unknown client and assignee cleared (assignee falls back to the author)', ghost && ghost.assignee_id === me.id && ghost.due_on === null, JSON.stringify(ghost));
const [taskTotalBefore] = await sql`select count(*)::int n from tasks`;
r = await staff.get(`/team/weekly/${id}`);
t.check('pending suggestions shown with Apply buttons', (r.html.match(/value="apply"/g) ?? []).length === 4);
t.check('nothing changed yet', (await sql`select status from tasks where id = ${task.id}`)[0].status === 'todo');

// apply the new task with an edited title
const create = sugg.find((q) => q.kind === 'create_task' && q.client_id === acme.id);
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${create.id}"`, { op: 'apply', title: `Deploy the new menu ${tag} (edited)` });
t.check('apply: task created', x.loc?.includes('did=created'), x.loc || msg(x.html));
t.check('the report page confirms it', (await staff.get(x.loc)).html.includes('Task created and added to the board.'));
const [made] = await sql`select id, assignee_id, client_id, due_on, priority, description from tasks where title = ${`Deploy the new menu ${tag} (edited)`}`;
t.check('task has the suggested client, assignee, due date and priority', made && made.assignee_id === me.id && made.client_id === acme.id && made.due_on?.toISOString().slice(0, 10) === due && made.priority === 'high', JSON.stringify(made));
t.check('task says which report it came from', made?.description.includes('weekly report'));
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${create.id}"`, { op: 'apply' });
t.check('applying twice is refused', x.loc?.includes('did=stale'), x.loc || msg(x.html));
t.check('applying twice made one task', (await sql`select count(*)::int n from tasks where title like ${`Deploy the new menu ${tag}%`}`)[0].n === 1);

// mark the open task done
const complete = sugg.find((q) => q.kind === 'complete_task');
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${complete.id}"`, { op: 'apply' });
t.check('apply: task marked done', x.loc?.includes('did=done'), x.loc || msg(x.html));
t.check('the open task is done', (await sql`select status from tasks where id = ${task.id}`)[0].status === 'done');

// dismiss the work log line
const log = sugg.find((q) => q.kind === 'log_work');
x = await staff.submit(`/team/weekly/${id}`, r.html, `name="sid" value="${log.id}"`, { op: 'dismiss' });
t.check('dismiss', x.loc?.includes('did=dismissed'), x.loc || msg(x.html));
t.check('dismissing logs nothing', (await sql`select count(*)::int n from activity where summary = ${`Fixed the checkout page ${tag}.`}`)[0].n === 0);

// suggesting again replaces only what is still pending
r = await staff.get(`/team/weekly/${id}`);
t.check('done list shows the applied task', r.html.includes('Done from this report') && r.html.includes(`/team/tasks/${made.id}`));
await claude({ text: JSON.stringify({ suggestions: [
  s({ kind: 'log_work', title: `Updated the opening hours ${tag}.`, client_id: acme.id }),
  s({ kind: 'log_work', title: `Fixed the contact form ${tag}.`, client_id: acme.id }),
] }) });
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Suggest again', {});
t.check('suggest again', /suggested 2 changes/.test(msg(x.html)), msg(x.html));
const after = await sql`select status, count(*)::int n from report_suggestions where report_id = ${id} group by status`;
const n = Object.fromEntries(after.map((a) => [a.status, a.n]));
t.check('the old pending one is replaced; applied and dismissed stay', n.pending === 2 && n.applied === 2 && n.dismissed === 1, JSON.stringify(n));

r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Apply all 2', {});
t.check('apply all', x.loc?.includes('did=all&n=2'), x.loc || msg(x.html));
t.check('apply all is confirmed', (await staff.get(x.loc)).html.includes('Applied 2 suggestions.'));
r = await staff.get(`/team/clients/${acme.id}`);
t.check('work log lines reach the client page', r.html.includes(`Updated the opening hours ${tag}.`) && r.html.includes(`Fixed the contact form ${tag}.`));
const [vis] = await sql`select client_visible, actor_id from activity where summary = ${`Fixed the contact form ${tag}.`}`;
t.check('logged as the report’s author, visible to the client', vis?.client_visible === true && vis.actor_id === me.id, JSON.stringify(vis));
t.check('apply all made no extra tasks', (await sql`select count(*)::int n from tasks`)[0].n === taskTotalBefore.n + 1);

// ---- Claude errors are explained, and change nothing
await claude({ status: 400 });
r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Suggest again', {});
t.check('an API error is explained', /could not read the report/.test(msg(x.html)), msg(x.html));
await claude({ text: 'not json' });
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Suggest again', {});
t.check('an unreadable answer is explained', /could not be read/.test(msg(x.html)), msg(x.html));
await claude({ text: '', stop_reason: 'refusal' });
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Suggest again', {});
t.check('a refusal is explained', /declined/.test(msg(x.html)), msg(x.html));

// ---- someone else's report: readable, not editable
const [other] = await sql`insert into users (email, name, kind, role, password_hash) values (${`zz-weekly-${tag}@example.test`}, ${`Zz Colleague ${tag}`}, 'staff', 'staff', 'x') returning id`;
const [theirs] = await sql`insert into weekly_reports (user_id, week_of, body) values (${other.id}, date_trunc('week', now())::date, '## Tasks\n- Their work') returning id`;
r = await staff.get(`/team/weekly/${theirs.id}`);
t.check('a colleague’s report is readable', r.status === 200 && r.html.includes('Their work'));
t.check('no Edit button on someone else’s report', !r.html.includes(`/team/weekly/${theirs.id}/edit`));
r = await staff.get(`/team/weekly/${theirs.id}/edit`);
t.check('their edit page sends you back to the report', r.status === 307 && r.loc?.endsWith(`/team/weekly/${theirs.id}`), `${r.status} ${r.loc}`);
r = await staff.get('/team/weekly');
t.check('colleague shows on this week’s list', r.html.includes(`Zz Colleague ${tag}`));

// ---- clients can't see any of it
const { s: client } = await inviteClient(base, staff, acme.id, `weekly-client-${tag}`);
r = await client.get('/team/weekly');
t.check('a client is kept out', r.status === 307 && !r.html.includes('Weekly reports'), String(r.status));
r = await browser(base).get(`/team/weekly/${id}`);
t.check('signed-out visitor is kept out', r.status === 307 || r.status === 302, String(r.status));

// ---- delete (admins can delete anyone's; tasks made from it stay)
r = await staff.get(`/team/weekly/${theirs.id}`);
x = await staff.submit(`/team/weekly/${theirs.id}`, r.html, 'Delete report', {});
t.check('admin deletes a colleague’s report', x.loc?.includes('/team/weekly?deleted=1'), x.loc || msg(x.html));
r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Delete report', {});
t.check('delete own report', x.loc?.includes('/team/weekly?deleted=1'), x.loc || msg(x.html));
t.check('suggestions go with it', (await sql`select count(*)::int n from report_suggestions where report_id = ${id}`)[0].n === 0);
t.check('tasks made from it stay', (await sql`select count(*)::int n from tasks where id = ${made.id}`)[0].n === 1);

// clean up the test colleague
await sql`delete from users where id = ${other.id}`;
await sql.end();
t.done();
