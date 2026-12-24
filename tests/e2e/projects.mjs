// Projects: the Projects page in the sidebar, adding projects (admins only, from Add project or a client's page), and
// BeamX's own projects (no client): their plan, tasks, Vault picker, search and dashboard, never shown to a client.
// Usage: node projects.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { emailLog, makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const admin = await signInStaff(base, token);
const [u] = await sql`insert into users (email, name, kind, role) values (${`kim-${tag}@example.test`}, ${`Kim ${tag}`}, 'staff', 'staff') returning id`;
const tok = randomBytes(32).toString('base64url');
await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
  values (${createHash('sha256').update(tok).digest('hex')}, ${u.id}, 'invite', now() + interval '1 day')`;
const staff = await signInStaff(base, tok);
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;
const fields = { url: '', hosting: '', repo_url: '', notes: '', templateId: '', startOn: '' };
const count = async () => (await sql`select count(*)::int as n from projects`)[0].n;

// ---- the Projects page
let r = await admin.get('/team');
t.check('the sidebar links to Projects', r.html.includes('href="/team/projects"'));
await sql`insert into projects (client_id, name) values (${acme.id}, ${`Bakery app ${tag}`})`;
r = await admin.get('/team/projects');
t.check('the Projects page lists client projects', r.status === 200 && un(r.html).includes(`Bakery app ${tag}`), String(r.status));
t.check('admins see Add project', r.html.includes('href="/team/projects/new"'));

// ---- staff can't add projects
r = await staff.get('/team/projects');
t.check('staff see the Projects page', r.status === 200 && un(r.html).includes(`Bakery app ${tag}`));
t.check('but not Add project', !r.html.includes('href="/team/projects/new"'));
r = await staff.get('/team/projects/new');
t.check('Add project sends staff away', r.status >= 300 && r.status < 400, String(r.status));
r = await staff.get(`/team/clients/${acme.id}`);
t.check("the client page has no add-project form for staff", !r.html.includes('Add a project'));
const before = await count();
const adminClientPage = (await admin.get(`/team/clients/${acme.id}`)).html;
t.check("admins still add projects from the client's page", adminClientPage.includes('Add a project'));
await staff.submit(`/team/clients/${acme.id}`, adminClientPage, '>Add project<', { ...fields, name: `Forged ${tag}` });
const newPage = (await admin.get('/team/projects/new')).html;
await staff.submit('/team/projects/new', newPage, 'new-project-client', { ...fields, name: `Forged two ${tag}`, clientId: '' });
t.check("staff posting an admin's form add nothing", (await count()) === before);

// ---- admins add projects
let x = await admin.submit(`/team/clients/${acme.id}`, adminClientPage, '>Add project<', { ...fields, name: `Menu site ${tag}` });
t.check("adding from the client's page", /added/.test(msg(x.html)) && (await sql`select client_id from projects where name = ${`Menu site ${tag}`}`)[0]?.client_id === acme.id, msg(x.html));

r = await admin.get('/team/projects/new');
t.check('Add project offers BeamX and the clients', r.html.includes('BeamX (our own)') && r.html.includes(`value="${acme.id}"`));
x = await admin.submit('/team/projects/new', r.html, 'new-project-client', { ...fields, name: '', clientId: '' });
t.check('a project needs a name', msg(x.html) !== '' && (await count()) === before + 1, msg(x.html));
x = await admin.submit('/team/projects/new', r.html, 'new-project-client', { ...fields, name: `Ordering ${tag}`, clientId: String(acme.id) });
const [ordering] = await sql`select id, client_id from projects where name = ${`Ordering ${tag}`}`;
t.check("a client's project from Add project", ordering?.client_id === acme.id);
t.check('and it opens the new project', x.loc?.endsWith(`/team/projects/${ordering?.id}`), x.loc || msg(x.html));
x = await admin.submit('/team/projects/new', r.html, 'new-project-client', { ...fields, name: `BeamX site ${tag}`, clientId: '', url: 'beamx.example', notes: 'Our own site' });
const [own] = await sql`select id, client_id, url from projects where name = ${`BeamX site ${tag}`}`;
t.check("BeamX's own project has no client", own && own.client_id === null && own.url === 'https://beamx.example', JSON.stringify(own));
r = await admin.get(`/team/projects/new?client=${acme.id}`);
t.check('Add project can start with a client chosen', un(r.html).includes('For Acme Bakery.') && !r.html.includes('new-project-client'));

// ---- BeamX's own project page
const page = `/team/projects/${own.id}`;
r = await admin.get(page);
t.check('its page opens', r.status === 200 && un(r.html).includes(`BeamX site ${tag}`), String(r.status));
t.check('marked as BeamX\'s own in the crumbs', un(r.html).includes('BeamX (our own)') && r.html.includes('href="/team/projects"'));
t.check('no "Show to the client" switch', !r.html.includes('Show to the client'));
r = await admin.get('/team/projects');
t.check('the Projects page lists it as BeamX\'s own', un(r.html).includes(`BeamX site ${tag}`) && un(r.html).includes('BeamX (our own)'));

// a milestone, due soon, marked done with "notify" forced: nobody is emailed, nothing for a client
const soon = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
r = await admin.get(page);
await admin.submit(page, r.html, 'name="projectId"', { name: `Relaunch ${tag}`, description: '', dueOn: soon });
const [m] = await sql`select id, show_to_client from milestones where project_id = ${own.id}`;
t.check('a milestone can be added', !!m);
t.check('it keeps the default switch, so templates stay normal', m?.show_to_client === true);
r = await admin.get(page);
t.check('no "Team only" label and no "Email" box', !un(r.html).includes('Team only') && !r.html.includes('name="notify"'));
r = await admin.get('/team');
t.check('the dashboard lists its milestone as BeamX\'s', un(r.html).includes(`Relaunch ${tag}`) && un(r.html).includes(`BeamX · BeamX site ${tag}`));

// a task on it, filed as internal even if a client is picked
r = await admin.get(`/team/tasks/new?project=${own.id}`);
t.check('the task form offers it under BeamX', un(r.html).includes(`label="BeamX · BeamX site ${tag}"`) && r.html.includes(`value="m:${m.id}"`));
x = await admin.submit('/team/tasks/new', r.html, 'name="title"', {
  title: `New homepage ${tag}`, description: '', status: 'done', priority: 'normal', dueOn: '', requestId: '', showToClient: 'on', assigneeIds: [], clientId: String(acme.id), plan: `m:${m.id}`,
});
const [task] = await sql`select client_id, project_id, milestone_id from tasks where title = ${`New homepage ${tag}`}`;
t.check('the task is internal, on the project and milestone', task && task.client_id === null && task.project_id === own.id && task.milestone_id === m.id, JSON.stringify(task));
r = await admin.get('/team/tasks?client=internal');
const projectSelect = r.html.match(/<select[^>]*name="project"[\s\S]*?<\/select>/)?.[0] ?? '';
t.check('"Internal only" on the board offers BeamX\'s projects only', projectSelect.includes(`value="${own.id}"`) && !projectSelect.includes(`value="${ordering.id}"`), projectSelect.slice(0, 200));

const { at } = await emailLog();
r = await admin.get(page);
const doneForm = (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('name="done"') && f.includes(`value="${m.id}"`));
x = await admin.submit(page, r.html, doneForm, { notify: 'on' });
t.check('it can be marked done', /is done/.test(msg(x.html)) && !/work log|Emailed|portal account/.test(msg(x.html)), msg(x.html));
const [act] = await sql`select client_id, client_visible from activity where kind = 'milestone_done' and summary like ${`%Relaunch ${tag}%`}`;
t.check('the activity is team-only with no client', act && act.client_id === null && act.client_visible === false, JSON.stringify(act));
t.check('nobody was emailed', !(await emailLog(at)).lines.some((l) => l.includes(`Relaunch ${tag}`)));

// edit its details
r = await admin.get(page);
x = await admin.submit(page, r.html, 'Save project', { ...fields, name: `BeamX website ${tag}`, url: 'beamx.example', status: 'active' });
t.check('its details can be edited', /Project saved/.test(msg(x.html)) && (await sql`select name from projects where id = ${own.id}`)[0]?.name === `BeamX website ${tag}`, msg(x.html));

// ---- other places that pick or find projects
r = await admin.get('/team/vault/new');
t.check('the Vault project picker has BeamX\'s own', /<optgroup label="BeamX \(our own\)">[\s\S]*?BeamX website/.test(un(r.html)));
x = await admin.submit('/team/vault/new', r.html, 'name="vaultPassword"', {
  label: `Site host ${tag}`, category: 'hosting', url: '', vaultUsername: 'admin', vaultPassword: 'pw', totpSecret: '', notes: '', clientId: String(acme.id), projectId: String(own.id),
});
t.check("a client's login can't be on BeamX's project", /different client/.test(msg(x.html)), msg(x.html));
x = await admin.submit('/team/vault/new', r.html, 'name="vaultPassword"', {
  label: `Site host ${tag}`, category: 'hosting', url: '', vaultUsername: 'admin', vaultPassword: 'pw', totpSecret: '', notes: '', clientId: '', projectId: String(own.id),
});
t.check("BeamX's own login can be", (await sql`select project_id from credentials where label = ${`Site host ${tag}`}`)[0]?.project_id === own.id, msg(x.html) || x.loc);
r = await admin.get(`/team/search?q=${encodeURIComponent(`BeamX website ${tag}`)}`);
t.check('search finds it, as BeamX\'s own', r.html.includes(`href="/team/projects/${own.id}"`) && un(r.html).includes('BeamX (our own)'));
r = await admin.get(page);
t.check('a project page links back to Projects', r.html.includes('Back to Projects'));

// ---- only admins edit a project's details; staff still work its plan
const orderingPage = `/team/projects/${ordering.id}`;
r = await staff.get(orderingPage);
t.check('staff see no Edit details on a project', r.status === 200 && !r.html.includes('Save project'));
t.check('staff still get the plan forms', r.html.includes('name="projectId"'));
await staff.submit(orderingPage, r.html, 'name="projectId"', { name: `Staff milestone ${tag}`, description: '', dueOn: '' });
t.check('staff can add a milestone', (await sql`select 1 from milestones where project_id = ${ordering.id} and name = ${`Staff milestone ${tag}`}`).length === 1);
r = await staff.get(`/team/clients/${acme.id}`);
t.check("staff see no project Edit on the client's page", !r.html.includes('Save project'));
const adminOrdering = (await admin.get(orderingPage)).html;
t.check('admins see "Who is it for?" when editing', adminOrdering.includes('Who is it for?') && adminOrdering.includes('name="clientId"'));
await staff.submit(orderingPage, adminOrdering, 'Save project', { ...fields, name: `Hacked ${tag}`, status: 'archived' });
t.check("staff posting an admin's edit form change nothing", (await sql`select name, status from projects where id = ${ordering.id}`)[0]?.name === `Ordering ${tag}`);

// ---- moving a project to another client, then to BeamX's own
const [zed] = await sql`select id from clients where name = 'Zed Logistics'`;
const [plainTask] = await sql`insert into tasks (title, client_id, project_id) values (${`Plain ${tag}`}, ${acme.id}, ${ordering.id}) returning id`;
const [req] = await sql`insert into requests (client_id, project_id, title) values (${acme.id}, ${ordering.id}, ${`Acme ask ${tag}`}) returning id`;
const [reqTask] = await sql`insert into tasks (title, client_id, project_id, request_id) values (${`For request ${tag}`}, ${acme.id}, ${ordering.id}, ${req.id}) returning id`;
const [ren] = await sql`insert into renewals (client_id, project_id, name, expires_on) values (${acme.id}, ${ordering.id}, ${`acme-${tag}.ng`}, '2030-01-01') returning id`;
x = await admin.submit(orderingPage, adminOrdering, 'Save project', { ...fields, name: `Ordering ${tag}`, status: 'active', clientId: String(zed.id) });
t.check('the save says where it went and what came along', /now belongs to Zed Logistics, with 1 task/.test(msg(x.html)) && /3 linked items/.test(msg(x.html)), msg(x.html));
t.check('the project is Zed\'s now', (await sql`select client_id from projects where id = ${ordering.id}`)[0]?.client_id === zed.id);
const taskRow = async (id) => (await sql`select client_id, project_id from tasks where id = ${id}`)[0];
t.check('its tasks follow it', (await taskRow(plainTask.id))?.client_id === zed.id);
const rt = await taskRow(reqTask.id);
t.check("a task for Acme's request stays with Acme and leaves the project", rt?.client_id === acme.id && rt?.project_id === null, JSON.stringify(rt));
const [rq] = await sql`select client_id, project_id from requests where id = ${req.id}`;
t.check("Acme's request keeps Acme and leaves the project", rq.client_id === acme.id && rq.project_id === null);
const [rn] = await sql`select client_id, project_id from renewals where id = ${ren.id}`;
t.check("Acme's renewal keeps Acme and leaves the project", rn.client_id === acme.id && rn.project_id === null);
const moves = await sql`select client_id from activity where summary = ${`Project Ordering ${tag} moved from Acme Bakery to Zed Logistics`}`;
t.check("the move is in both clients' activity", moves.length === 2 && moves.some((a) => a.client_id === acme.id) && moves.some((a) => a.client_id === zed.id));
x = await admin.submit(orderingPage, (await admin.get(orderingPage)).html, 'Save project', { ...fields, name: `Ordering ${tag}`, status: 'active', clientId: '' });
t.check("it can become BeamX's own", (await sql`select client_id from projects where id = ${ordering.id}`)[0]?.client_id === null && (await taskRow(plainTask.id))?.client_id === null, msg(x.html));

await sql.end();
t.done();
