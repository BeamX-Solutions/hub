// Project plans: a page per project, milestones (add, edit, reorder, mark done, reopen, delete), tasks filed under a
// project and milestone from the task form, progress and the "all tasks done" prompt, the board's project filter,
// and staff-only access.
// Usage: node project-plans.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { inviteClient, makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const staff = await signInStaff(base, token);
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;
const [zed] = await sql`select id from clients where name = 'Zed Logistics'`;
const [project] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`Shop ${tag}`}) returning id, name`;
const [zedProject] = await sql`select id from projects where client_id = ${zed.id} order by id limit 1`;
const page = `/team/projects/${project.id}`;
const milestones = () => sql`select id, name, position, description, due_on, completed_at, completed_by from milestones where project_id = ${project.id} order by position, id`;

// ---- the project page and the link to it
let r = await staff.get(`/team/clients/${acme.id}`);
t.check('the client page links to the project page', r.html.includes(`href="${page}"`));
r = await staff.get(page);
t.check('the project page opens with an empty plan', r.status === 200 && un(r.html).includes(project.name) && r.html.includes('No plan yet'), String(r.status));
t.check('an unknown project is not found', (await staff.get('/team/projects/999999')).status === 404);

// ---- add milestones
let x = await staff.submit(page, r.html, 'name="projectId"', { name: '', description: '', dueOn: '' });
t.check('a milestone needs a name', /Name the milestone/.test(msg(x.html)), msg(x.html));
for (const [name, dueOn] of [['Design', ''], ['Build', '2030-03-01'], ['Launch', '']]) {
  r = await staff.get(page);
  x = await staff.submit(page, r.html, 'name="projectId"', { name, description: name === 'Design' ? 'Homepage and shop pages' : '', dueOn });
}
let ms = await milestones();
t.check('three milestones in order', ms.map((m) => m.name).join() === 'Design,Build,Launch', JSON.stringify(ms.map((m) => m.name)));
t.check('the target date and description are kept', ms[1]?.due_on && ms[0]?.description === 'Homepage and shop pages');
const [design, build, launch] = ms;
r = await staff.get(page);
t.check('the page lists them with their state', un(r.html).includes('Design') && un(r.html).includes('Not started') && r.html.includes('0 of 0 tasks'));

// ---- reorder
const moveForm = (id) => (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('name="dir"') && f.includes(`name="id" value="${id}"`));
await staff.submit(page, r.html, moveForm(launch.id), { dir: 'up' });
ms = await milestones();
t.check('moving Launch up puts it before Build', ms.map((m) => m.name).join() === 'Design,Launch,Build', JSON.stringify(ms.map((m) => m.name)));
r = await staff.get(page);
await staff.submit(page, r.html, moveForm(launch.id), { dir: 'down' });
r = await staff.get(page);
await staff.submit(page, r.html, moveForm(design.id), { dir: 'up' });
ms = await milestones();
t.check('moving it back, and the first one up, changes nothing else', ms.map((m) => m.name).join() === 'Design,Build,Launch', JSON.stringify(ms.map((m) => m.name)));

// ---- edit
r = await staff.get(page);
const editForm = (id) => (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('Save milestone') && f.includes(`name="id" value="${id}"`));
x = await staff.submit(page, r.html, editForm(build.id), { name: 'Build and test', description: 'Shop, checkout, emails', dueOn: '2030-03-15' });
t.check('a milestone can be edited', /Milestone saved/.test(msg(x.html)) && (await milestones())[1]?.name === 'Build and test', msg(x.html));

// ---- a task under a milestone, from the project page
r = await staff.get(`/team/tasks/new?project=${project.id}&milestone=${design.id}`);
t.check('the task form offers the project and its milestones', r.html.includes(`value="p:${project.id}"`) && r.html.includes(`value="m:${design.id}"`) && r.html.includes(`value="m:${launch.id}"`));
t.check('the milestone it was opened from is chosen', new RegExp(`<option[^>]*value="m:${design.id}"[^>]*selected|<option[^>]*selected[^>]*value="m:${design.id}"`).test(r.html));
const fields = { description: '', status: 'todo', priority: 'normal', dueOn: '', requestId: '', showToClient: 'on', assigneeIds: [] };
x = await staff.submit('/team/tasks/new', r.html, 'name="title"', { ...fields, title: `Homepage design ${tag}`, clientId: String(zed.id), plan: `m:${design.id}` });
t.check('saving goes back to the project', x.loc?.includes(page), x.loc || msg(x.html));
const [t1] = await sql`select id, project_id, milestone_id, client_id from tasks where title = ${`Homepage design ${tag}`}`;
t.check('the task is on the project and milestone', t1?.project_id === project.id && t1?.milestone_id === design.id);
t.check("the project's client wins over the client picked", t1?.client_id === acme.id);

r = await staff.get('/team/tasks/new');
x = await staff.submit('/team/tasks/new', r.html, 'name="title"', { ...fields, title: `Shop copy ${tag}`, clientId: '', plan: `p:${project.id}` });
const [t2] = await sql`select id, project_id, milestone_id, client_id from tasks where title = ${`Shop copy ${tag}`}`;
t.check('a task can be on the project with no milestone', t2?.project_id === project.id && t2?.milestone_id === null && t2?.client_id === acme.id);
t.check('from the board it goes back to the board', x.loc?.endsWith('/team/tasks'), x.loc);

const [zedReq] = await sql`insert into requests (client_id, title) values (${zed.id}, ${`Zed request ${tag}`}) returning id`;
r = await staff.get('/team/tasks/new');
x = await staff.submit('/team/tasks/new', r.html, 'name="title"', { ...fields, title: `Mismatch ${tag}`, clientId: '', requestId: String(zedReq.id), plan: `p:${project.id}` });
t.check("a request from another client than the project's is refused", /different client/.test(msg(x.html)), msg(x.html));
x = await staff.submit('/team/tasks/new', r.html, 'name="title"', { ...fields, title: `Gone ${tag}`, clientId: '', plan: 'm:999999' });
t.check('a milestone that does not exist is refused', /no longer exists/.test(msg(x.html)), msg(x.html));

// ---- progress, and the prompt when every task is done
r = await staff.get(page);
t.check('the page shows its tasks under the milestone and the loose one under Other tasks', un(r.html).includes(`Homepage design ${tag}`) && un(r.html).split('Other tasks')[1]?.includes(`Shop copy ${tag}`));
t.check('progress counts it', r.html.includes('0 of 1 tasks'));
await sql`update tasks set status = 'in_progress' where id = ${t1.id}`;
r = await staff.get(page);
const designBlock = () => un(r.html).split(`id="milestone-${design.id}"`)[1]?.split('id="milestone-')[0] ?? '';
t.check('a started task makes the milestone In progress', designBlock().includes('In progress'));
r = await staff.get(`/team/tasks/${t1.id}`);
x = await staff.submit(`/team/tasks/${t1.id}`, r.html, 'name="title"', { ...fields, title: `Homepage design ${tag}`, clientId: String(acme.id), status: 'done', plan: `m:${design.id}` });
t.check('the task is finished from its page', /Task saved/.test(msg(x.html)), msg(x.html));
t.check('the task page shows the project and milestone', un(r.html).includes(project.name) && un(r.html).includes('→ Design'));
r = await staff.get(page);
t.check('finishing every task does not close the milestone', (await milestones())[0]?.completed_at === null);
t.check('but asks whether to', designBlock().includes('Mark this milestone done?') && r.html.includes('1 of 1 tasks'));

// ---- mark done and reopen
const doneForm = (id) => (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('name="done"') && f.includes(`name="id" value="${id}"`));
x = await staff.submit(page, r.html, doneForm(design.id), {});
ms = await milestones();
t.check('Mark done closes it', ms[0]?.completed_at && /Design is done/.test(msg(x.html)), msg(x.html));
const [act] = await sql`select client_visible from activity where kind = 'milestone_done' and client_id = ${acme.id} and summary = ${`${project.name}: Design finished`} order by id desc limit 1`;
t.check("it is in the client's activity, for the team only", act && act.client_visible === false);
r = await staff.get(page);
t.check('the page shows it done with who did it', designBlock().includes('Done') && designBlock().includes('Marked done by') && r.html.includes('1 of 3 milestones done'));
r = await staff.get(`/team/clients/${acme.id}`);
t.check('the client page shows the plan progress', r.html.includes('Plan: 1 of 3 milestones done'));
r = await staff.get(page);
x = await staff.submit(page, r.html, doneForm(design.id), {});
t.check('Reopen opens it again', (await milestones())[0]?.completed_at === null && /open again/.test(msg(x.html)), msg(x.html));
r = await staff.get(page);
x = await staff.submit(page, r.html, doneForm(build.id), {});
t.check('a milestone can be marked done before its tasks are', (await milestones())[1]?.completed_at !== null);

// ---- the board
await sql`insert into tasks (title, client_id) values (${`Elsewhere ${tag}`}, ${acme.id})`;
r = await staff.get(`/team/tasks?project=${project.id}`);
t.check('the board filters by project', un(r.html).includes(`Shop copy ${tag}`) && !un(r.html).includes(`Elsewhere ${tag}`));
const card = un(r.html).split('<article').find((c) => c.includes(`Shop copy ${tag}`)) ?? '';
t.check('cards name the project', card.includes(`href="${page}"`));
r = await staff.get(`/team/tasks?client=${zed.id}`);
const projectSelect = r.html.split('id="project"')[1]?.split('</select>')[0] ?? '';
t.check("a client's filter lists only that client's projects", projectSelect.includes(`value="${zedProject.id}"`) && !projectSelect.includes(`value="${project.id}"`), projectSelect.slice(0, 300));

// ---- delete a milestone: its tasks stay on the project
r = await staff.get(page);
x = await staff.submit(page, r.html, (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('Delete milestone') && f.includes(`name="id" value="${design.id}"`)), {});
const [after] = await sql`select project_id, milestone_id from tasks where id = ${t1.id}`;
t.check('deleting a milestone keeps its tasks on the project', (await milestones()).length === 2 && after.project_id === project.id && after.milestone_id === null, msg(x.html));

// ---- staff only
const anon = await fetch(base + page, { redirect: 'manual' });
t.check('signed-out visitors are sent to sign in', anon.status >= 300 && anon.status < 400);
const { s: client } = await inviteClient(base, staff, acme.id, 'plan-client');
r = await client.get(page);
t.check("the client's own users can't open it", r.status >= 300 && r.status < 400 && !un(r.html).includes('Build and test'), String(r.status));

await sql.end();
t.done();
