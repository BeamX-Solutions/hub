// Project plans for clients: the "Show to the client" switch, the portal's Projects page and overview card (only
// their own active projects' visible milestones, never tasks), and marking a milestone done: the client's work log,
// the monthly report and the optional email. Templates keep the switch.
// Usage: node client-plans.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { emailLog, inviteClient, makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const staff = await signInStaff(base, token);
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;
const [zed] = await sql`select id from clients where name = 'Zed Logistics'`;
const [project] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`Bakery app ${tag}`}) returning id, name`;
const page = `/team/projects/${project.id}`;
const ms = () => sql`select id, name, show_to_client, completed_at from milestones where project_id = ${project.id} order by position`;

// ---- the switch on the milestone form
let r = await staff.get(page);
const addForm = (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('Add milestone')) ?? '';
t.check('new milestones are shown to the client by default', /<input[^>]*name="showToClient"[^>]*checked/.test(addForm));
for (const [name, description, show] of [['Design', 'Screens for ordering and loyalty', true], [`Internal QA ${tag}`, 'Team checklist', false], ['Launch', '', true]]) {
  r = await staff.get(page);
  await staff.submit(page, r.html, 'Add milestone', { name, description, dueOn: name === 'Launch' ? '2031-05-20' : '', ...(show && { showToClient: 'on' }) });
}
let rows = await ms();
const [design, qa, launch] = rows;
t.check('the switch is saved', rows.map((m) => m.show_to_client).join() === 'true,false,true', JSON.stringify(rows));
r = await staff.get(page);
t.check('a hidden milestone is labelled Team only', (un(r.html).split(`id="milestone-${qa.id}"`)[1] ?? '').split('id="milestone-')[0].includes('Team only'));
await sql`insert into tasks (title, status, client_id, project_id, milestone_id) values (${`Secret task ${tag}`}, 'in_progress', ${acme.id}, ${project.id}, ${design.id})`;

// Another client's plan and an archived project's plan, which Acme must not see.
const [zp] = await sql`insert into projects (client_id, name) values (${zed.id}, ${`Zed portal ${tag}`}) returning id`;
await sql`insert into milestones (project_id, name) values (${zp.id}, ${`Zed step ${tag}`})`;
const [old] = await sql`insert into projects (client_id, name, status) values (${acme.id}, ${`Old site ${tag}`}, 'archived') returning id`;
await sql`insert into milestones (project_id, name) values (${old.id}, ${`Old step ${tag}`})`;

// ---- the portal
const { s: client, email: clientEmail } = await inviteClient(base, staff, acme.id, 'plans-client');
r = await client.get('/portal/projects');
let h = un(r.html);
t.check('the portal has a Projects page in its menu', r.status === 200 && r.html.includes('href="/portal/projects"'), String(r.status));
t.check('it shows the visible milestones with description and target date', h.includes(project.name) && h.includes('Design') && h.includes('Screens for ordering and loyalty') && h.includes('Launch') && h.includes('Target 20 May 2031'));
t.check('a started milestone is In progress, a later one Coming up', h.includes('In progress') && h.includes('Coming up'));
t.check('never a hidden milestone or a task', !h.includes(`Internal QA ${tag}`) && !h.includes('Team checklist') && !h.includes(`Secret task ${tag}`));
t.check("never another client's plan or an archived project", !h.includes(`Zed step ${tag}`) && !h.includes(`Old step ${tag}`));
t.check('progress counts visible milestones only', h.includes('0 of 2 done'));
r = await client.get('/portal');
h = un(r.html);
t.check('the overview shows the project with what is next', h.includes('Your projects') && h.includes(project.name) && h.includes('Next: Design'));

// ---- mark a visible milestone done, with the email
r = await staff.get(page);
const doneForm = (id) => (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('name="done"') && f.includes(`name="id" value="${id}"`)) ?? '';
t.check('"Email the client" is offered on visible milestones only', doneForm(design.id).includes('name="notify"') && !doneForm(qa.id).includes('name="notify"'));
let at = (await emailLog()).at;
let x = await staff.submit(page, r.html, doneForm(design.id), { notify: 'on' });
t.check('marking it done says the client was told', /work log/.test(msg(x.html)) && /Emailed/.test(msg(x.html)), msg(x.html));
let mails = (await emailLog(at)).lines.filter((l) => l.includes(`${project.name}: Design is done`));
t.check('the client is emailed, with a link to the plan', mails.length === 1 && mails[0].includes(clientEmail) && mails[0].includes('/portal/projects'), mails.join('\n'));
let [act] = await sql`select summary, client_visible from activity where client_id = ${acme.id} and kind = 'milestone_done' order by id desc limit 1`;
t.check("it goes in the client's work log", act?.client_visible === true && act.summary === `${project.name}: Design finished`, JSON.stringify(act));
r = await client.get('/portal/activity');
t.check('the client sees it in their work log', un(r.html).includes(`${project.name}: Design finished`));
r = await client.get('/portal/projects');
t.check('and as Done in the plan, with the date', un(r.html).includes('Finished ') && un(r.html).includes('1 of 2 done'));
const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).slice(0, 7);
r = await staff.get(`/team/reports/${acme.id}/${month}`);
t.check("it is in this month's report", un(r.html).includes(`${project.name}: Design finished`), String(r.status));

// ---- a hidden milestone: team-only, never emailed
r = await staff.get(page);
at = (await emailLog()).at;
x = await staff.submit(page, r.html, doneForm(qa.id), { notify: 'on' });
[act] = await sql`select client_visible from activity where client_id = ${acme.id} and kind = 'milestone_done' and summary like ${`%Internal QA ${tag}%`}`;
t.check('a hidden milestone stays out of the work log', act?.client_visible === false && !/work log/.test(msg(x.html)), msg(x.html));
t.check('and is never emailed, even if asked', (await emailLog(at)).lines.filter((l) => l.includes(`Internal QA ${tag}`)).length === 0);

// ---- without the tick, no email; reopening is team-only
r = await staff.get(page);
at = (await emailLog()).at;
await staff.submit(page, r.html, doneForm(launch.id), {});
t.check('without the tick nobody is emailed', (await emailLog(at)).lines.filter((l) => l.includes(`${project.name}: Launch`)).length === 0 && (await ms())[2]?.completed_at !== null);
r = await staff.get(page);
await staff.submit(page, r.html, doneForm(launch.id), {});
[act] = await sql`select client_visible from activity where client_id = ${acme.id} and kind = 'milestone_reopened' order by id desc limit 1`;
t.check('reopening is team-only', act?.client_visible === false && (await ms())[2]?.completed_at === null);

// ---- hide a milestone after the fact
r = await staff.get(page);
const editForm = (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('Save milestone') && f.includes(`name="id" value="${launch.id}"`));
x = await staff.submit(page, r.html, editForm, { name: 'Launch', description: '', dueOn: '2031-05-20' });
r = await client.get('/portal/projects');
t.check('unticking the switch takes it out of the portal', /Milestone saved/.test(msg(x.html)) && (await ms())[2]?.show_to_client === false && !un(r.html).includes('Target 20 May 2031'), msg(x.html));

// ---- templates keep the switch
r = await staff.get(page);
await staff.submit(page, r.html, 'Save template', { name: `Client plan ${tag}` });
const [tpl] = await sql`select id from plan_templates where name = ${`Client plan ${tag}`}`;
const tms = tpl ? await sql`select name, show_to_client from plan_template_milestones where template_id = ${tpl.id} order by position` : [];
t.check('a template remembers which milestones are team-only', tms.map((m) => m.show_to_client).join() === 'true,false,false', JSON.stringify(tms));
const [np] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`From template ${tag}`}) returning id`;
r = await staff.get(`/team/projects/${np.id}`);
await staff.submit(`/team/projects/${np.id}`, r.html, 'name="templateId"', { templateId: String(tpl?.id), startOn: '' });
t.check('and a project started from it keeps them hidden', (await sql`select show_to_client from milestones where project_id = ${np.id} order by position`).map((m) => m.show_to_client).join() === 'true,false,false');

// ---- other clients
const { s: zedUser } = await inviteClient(base, staff, zed.id, 'plans-zed');
r = await zedUser.get('/portal/projects');
t.check("another client's users see only their own plans", un(r.html).includes(`Zed step ${tag}`) && !un(r.html).includes(project.name));

await sql.end();
t.done();
