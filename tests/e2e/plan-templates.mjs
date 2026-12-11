// Plan templates and "Milestones due" on the dashboard: save a project's plan as a template (dates kept as days after
// the start, tasks as titles), start a new project from it on the client page, add one to an existing plan, replace,
// rename and delete templates, and the dashboard's list of milestones due in the next two weeks.
// Usage: node plan-templates.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const staff = await signInStaff(base, token);
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const lagosToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const plus = (iso, n) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

// A project with a plan made on 1 January 2030: Design due 15 Jan, Build due 14 Feb, Launch with no date.
const [src] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`Source ${tag}`}) returning id`;
const mk = (name, pos, due) => sql`insert into milestones (project_id, position, name, description, due_on, created_at)
  values (${src.id}, ${pos}, ${name}, ${name === 'Design' ? 'Pages signed off' : ''}, ${due}, '2030-01-01T09:00:00+01:00') returning id`;
const [[design], [build]] = [await mk('Design', 1, '2030-01-15'), await mk('Build', 2, '2030-02-14'), await mk('Launch', 3, null)];
for (const [title, m, status] of [['Wireframes', design.id, 'done'], ['Homepage design', design.id, 'todo'], ['Checkout', build.id, 'in_progress']]) {
  await sql`insert into tasks (title, status, client_id, project_id, milestone_id) values (${title}, ${status}, ${acme.id}, ${src.id}, ${m})`;
}
const srcPage = `/team/projects/${src.id}`;

// ---- save as template
let r = await staff.get(srcPage);
t.check('a project with a plan offers "Save as template"', r.html.includes('Save template'));
const name = `Website build ${tag}`;
let x = await staff.submit(srcPage, r.html, 'Save template', { name: '' });
t.check('a new template needs a name', /Name the template/.test(msg(x.html)), msg(x.html));
x = await staff.submit(srcPage, r.html, 'Save template', { name });
t.check('the plan is saved as a template', msg(x.html).includes(`Saved as the template "${name}"`), msg(x.html));
const [tpl] = await sql`select id from plan_templates where name = ${name}`;
const tms = tpl ? await sql`select id, name, description, offset_days from plan_template_milestones where template_id = ${tpl.id} order by position` : [];
t.check('its milestones keep their order and description', tms.map((m) => m.name).join() === 'Design,Build,Launch' && tms[0]?.description === 'Pages signed off');
t.check('target dates become days after the plan was made', tms[0]?.offset_days === 14 && tms[1]?.offset_days === 44 && tms[2]?.offset_days === null, JSON.stringify(tms.map((m) => m.offset_days)));
const ttasks = tpl ? await sql`select k.title, m.name from plan_template_tasks k join plan_template_milestones m on m.id = k.template_milestone_id where m.template_id = ${tpl.id} order by m.position, k.position` : [];
t.check('task titles are saved under their milestone, finished ones too', ttasks.map((k) => `${k.name}:${k.title}`).join() === 'Design:Wireframes,Design:Homepage design,Build:Checkout', JSON.stringify(ttasks));

r = await staff.get('/team/projects/templates');
t.check('the templates page lists it with its pacing', un(r.html).includes(name) && r.html.includes('14 days after the start') && r.html.includes('No target date') && un(r.html).includes('Homepage design'));

// ---- start a new project from it on the client page
r = await staff.get(`/team/clients/${acme.id}`);
t.check('the add-project form offers the template', r.html.includes(`value="${tpl?.id}"`) && r.html.includes('name="startOn"'));
x = await staff.submit(`/team/clients/${acme.id}`, r.html, 'name="templateId"', { name: `New shop ${tag}`, url: '', hosting: '', repo_url: '', notes: '', templateId: String(tpl?.id), startOn: '2031-03-01' });
t.check('the project is added with its plan', msg(x.html).includes('Added 3 milestones and 3 tasks') && msg(x.html).includes('backlog'), msg(x.html));
const [neu] = await sql`select id from projects where name = ${`New shop ${tag}`}`;
const nms = neu ? await sql`select id, name, due_on, completed_at from milestones where project_id = ${neu.id} order by position` : [];
t.check('target dates are counted from the start date', nms.map((m) => `${m.name}:${day(m.due_on)}`).join() === 'Design:2031-03-15,Build:2031-04-14,Launch:null', JSON.stringify(nms.map((m) => [m.name, day(m.due_on)])));
const ntasks = neu ? await sql`select t.title, t.status, t.client_id, t.milestone_id, (select count(*)::int from task_assignees a where a.task_id = t.id) as people from tasks t where t.project_id = ${neu.id} order by t.id` : [];
t.check('its tasks are in the backlog, unassigned, under their milestones', ntasks.length === 3 && ntasks.every((k) => k.status === 'backlog' && k.client_id === acme.id && k.people === 0) && ntasks[2]?.milestone_id === nms[1]?.id, JSON.stringify(ntasks));
t.check('nothing comes over as done', nms.every((m) => m.completed_at === null));

// ---- add it to an existing plan, with no start date
const [other] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`Other ${tag}`}) returning id`;
await sql`insert into milestones (project_id, position, name) values (${other.id}, 1, 'Kick-off')`;
r = await staff.get(`/team/projects/${other.id}`);
t.check('the project page offers the template', r.html.includes('Start from a template') && r.html.includes(`value="${tpl?.id}"`));
x = await staff.submit(`/team/projects/${other.id}`, r.html, 'name="templateId"', { templateId: String(tpl?.id), startOn: '' });
const oms = await sql`select name, due_on from milestones where project_id = ${other.id} order by position`;
t.check("its milestones go after the plan's own, with no dates", oms.map((m) => m.name).join() === 'Kick-off,Design,Build,Launch' && oms.every((m) => m.due_on === null), msg(x.html));
x = await staff.submit(`/team/projects/${other.id}`, r.html, 'name="templateId"', { templateId: '999999', startOn: '' });
t.check('a template that does not exist is refused', /Choose a template/.test(msg(x.html)), msg(x.html));

// ---- replace a template with a changed plan, keeping its name
await sql`insert into milestones (project_id, position, name) values (${src.id}, 4, 'Handover')`;
r = await staff.get(srcPage);
x = await staff.submit(srcPage, r.html, 'Save template', { name: '', replaceId: String(tpl?.id) });
t.check('saving over a template replaces it and keeps its name', /replaced/.test(msg(x.html)) && (await sql`select count(*)::int as n from plan_template_milestones where template_id = ${tpl?.id}`)[0].n === 4 && (await sql`select name from plan_templates where id = ${tpl?.id}`)[0]?.name === name, msg(x.html));
t.check('and makes no second template', (await sql`select count(*)::int as n from plan_templates where name = ${name}`)[0].n === 1);

// ---- rename and delete
r = await staff.get('/team/projects/templates');
const form = (label) => (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(label) && f.includes(`name="id" value="${tpl?.id}"`));
x = await staff.submit('/team/projects/templates', r.html, form('Save name'), { name: `Shop build ${tag}` });
t.check('a template can be renamed', /renamed/.test(msg(x.html)) && (await sql`select name from plan_templates where id = ${tpl?.id}`)[0]?.name === `Shop build ${tag}`, msg(x.html));
r = await staff.get('/team/projects/templates');
await staff.submit('/team/projects/templates', r.html, form('Delete template'), {});
t.check('a template can be deleted', (await sql`select count(*)::int as n from plan_templates where id = ${tpl?.id}`)[0].n === 0);
t.check('projects started from it keep their plans', (await sql`select count(*)::int as n from milestones where project_id = ${neu?.id}`)[0].n === 3);

// ---- the dashboard: open milestones due within two weeks, overdue ones included
const [dash] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`Dash ${tag}`}) returning id`;
for (const [n, due, done] of [[`Soon ${tag}`, plus(lagosToday, 3), false], [`Late ${tag}`, plus(lagosToday, -2), false], [`Far ${tag}`, plus(lagosToday, 30), false], [`Finished ${tag}`, plus(lagosToday, 1), true]]) {
  await sql`insert into milestones (project_id, name, due_on, completed_at) values (${dash.id}, ${n}, ${due}, ${done ? new Date() : null})`;
}
r = await staff.get('/team');
const dashHtml = un(r.html);
t.check('the dashboard lists milestones due soon and overdue', dashHtml.includes('Milestones due in the next 2 weeks') && dashHtml.includes(`Soon ${tag}`) && dashHtml.includes(`Late ${tag}`));
t.check('but not later ones or finished ones', !dashHtml.includes(`Far ${tag}`) && !dashHtml.includes(`Finished ${tag}`));
t.check('each links to its place in the plan', r.html.includes(`href="/team/projects/${dash.id}#milestone-`));
await sql`update projects set status = 'archived' where id = ${dash.id}`;
r = await staff.get('/team');
t.check('archived projects drop off', !un(r.html).includes(`Soon ${tag}`));

// ---- staff only
const anon = await fetch(`${base}/team/projects/templates`, { redirect: 'manual' });
t.check('signed-out visitors are sent to sign in', anon.status >= 300 && anon.status < 400);

await sql.end();
t.done();
