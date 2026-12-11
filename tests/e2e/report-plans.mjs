// Weekly reports and project plans: new tasks suggested under a project and milestone, with a suggested person (named
// in the report, or whoever has the milestone's tasks); "Milestone done" suggestions from finished tasks or a line
// naming the milestone; applying them; Claude's version of the same; and drafts that name the project.
// Usage: node report-plans.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const fake = process.env.E2E_FAKE_SITE;
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const claude = (next) => fetch(`${fake}/anthropic/next`, { method: 'POST', body: JSON.stringify(next) });

const staff = await signInStaff(base, token);
const [me] = await sql`select id, name from users where email = ${adminEmail}`;
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;
const person = async (first) => (await sql`insert into users (email, name, kind, role) values (${`${first}-${tag}@example.test`}, ${`${first} ${tag}`}, 'staff', 'staff') returning id, name`)[0];
const kemi = await person('Kemi');
const tobi = await person('Tobi');

// A plan: Design (one open task of the author's, one done) and Build (Tobi's tasks, one open).
const app = `Ordering app ${tag}`;
const [project] = await sql`insert into projects (client_id, name) values (${acme.id}, ${app}) returning id`;
const [design] = await sql`insert into milestones (project_id, position, name) values (${project.id}, 1, 'Design') returning id`;
const [build] = await sql`insert into milestones (project_id, position, name) values (${project.id}, 2, 'Build') returning id`;
const task = async (title, m, status, who) => {
  const [row] = await sql`insert into tasks (title, status, client_id, project_id, milestone_id, assignee_id) values (${title}, ${status}, ${acme.id}, ${project.id}, ${m}, ${who}) returning id`;
  await sql`insert into task_assignees (task_id, user_id) values (${row.id}, ${who})`;
  return row.id;
};
const screens = await task(`Draw the order screens ${tag}`, design.id, 'todo', me.id);
await task(`Pick the colours ${tag}`, design.id, 'done', me.id);
await task(`Build the cart ${tag}`, build.id, 'todo', tobi.id);
await task(`Set up payments ${tag}`, build.id, 'done', tobi.id);

const body = [
  '## Tasks', '',
  '### Acme Bakery',
  `- Draw the order screens ${tag}`, '',
  `### ${app}`,
  '- Build signed off by the owner', '',
  '## Backlog', '',
  `### ${app}`,
  `- Add a loyalty banner ${tag}`,
  `- Build the delivery tracker ${tag}`,
  `- Kemi to test the checkout flow ${tag}`, '',
  '### BeamX website',
  `- Write the launch post ${tag}`,
].join('\n');

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
let r = await staff.get('/team/weekly/new');
let x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body, week: today });
const id = x.loc?.match(/\/team\/weekly\/(\d+)/)?.[1];
t.check('report saved', !!id, x.loc || msg(x.html));
const sugg = async () => sql`select * from report_suggestions where report_id = ${id} order by id`;
let all = await sugg();
const by = (kind, f) => all.find((s) => s.kind === kind && f(s));

// ---- milestones done
t.check('the finished line marks its task done', !!by('complete_task', (s) => s.task_id === screens));
const dm = by('complete_milestone', (s) => s.milestone_id === design.id);
t.check('finishing the last open task of Design suggests marking Design done', dm && dm.project_id === project.id && /last open task/.test(dm.reason ?? ''), JSON.stringify(dm));
const bm = by('complete_milestone', (s) => s.milestone_id === build.id);
t.check('"Build signed off" under the project suggests marking Build done', bm && bm.reason === 'Build signed off by the owner', JSON.stringify(bm));

// ---- new tasks in the plan, with a suggested person
const banner = by('create_task', (s) => s.title === `Add a loyalty banner ${tag}`);
t.check('a backlog line under the project goes in its current milestone', banner?.project_id === project.id && banner?.milestone_id === design.id && banner?.client_id === acme.id, JSON.stringify(banner));
t.check('for the author, who has tasks there', banner?.assignee_id === me.id && banner?.assignee_reason === null);
const tracker = by('create_task', (s) => s.title === `Build the delivery tracker ${tag}`);
t.check('a line naming a milestone goes in that one', tracker?.milestone_id === build.id, JSON.stringify(tracker));
t.check('for whoever has its tasks when the author has none there', tracker?.assignee_id === tobi.id && tracker?.assignee_reason === 'has 2 of the tasks in Build', JSON.stringify(tracker));
const kemiTask = by('create_task', (s) => s.title.startsWith('Kemi to test'));
t.check('a person named in the line is suggested', kemiTask?.assignee_id === kemi.id && kemiTask?.assignee_reason === 'named in the report', JSON.stringify(kemiTask));
const post = by('create_task', (s) => s.title === `Write the launch post ${tag}`);
t.check('internal work stays out of any plan', post && post.project_id === null && post.milestone_id === null && post.client_id === null, JSON.stringify(post));

// ---- the report page
r = await staff.get(`/team/weekly/${id}`);
let h = un(r.html);
t.check('the page shows Milestone done suggestions', h.includes('Milestone done') && h.includes(`${app} → Design`) && h.includes('Mark milestone done'));
t.check('new tasks have a Project picker set to the milestone', new RegExp(`<option[^>]*value="m:${design.id}"[^>]*selected|<option[^>]*selected[^>]*value="m:${design.id}"`).test(r.html));
t.check('and say why a person was suggested', h.includes('Suggested person: has 2 of the tasks in Build'));

// ---- apply: move one task to another milestone; mark the task and then the milestone done
const formFor = (sid) => (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(`name="sid" value="${sid}"`));
x = await staff.submit(`/team/weekly/${id}`, r.html, formFor(banner.id), { op: 'apply', title: banner.title, clientId: '', assigneeId: String(me.id), dueOn: '', priority: 'normal', plan: `m:${build.id}` });
const [made] = await sql`select project_id, milestone_id, client_id from tasks where title = ${banner.title}`;
t.check('a task can be moved to another milestone before creating it', made?.project_id === project.id && made?.milestone_id === build.id && made?.client_id === acme.id, JSON.stringify(made));
r = await staff.get(`/team/weekly/${id}`);
await staff.submit(`/team/weekly/${id}`, r.html, formFor(by('complete_task', (s) => s.task_id === screens).id), { op: 'apply' });
r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, formFor(dm.id), { op: 'apply' });
const [d] = await sql`select completed_at, completed_by from milestones where id = ${design.id}`;
t.check('applying marks the milestone done', d.completed_at && d.completed_by === me.id && x.loc?.includes('did=milestone'), x.loc);
const [act] = await sql`select client_visible from activity where kind = 'milestone_done' and summary = ${`${app}: Design finished`}`;
t.check("it goes in the client's work log like any milestone", act?.client_visible === true);

// ---- apply all, then check again: nothing comes back
r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Apply all', {});
t.check('apply all works', x.loc?.includes('did=all'), x.loc || msg(x.html));
const [tr] = await sql`select milestone_id, assignee_id from tasks where title = ${`Build the delivery tracker ${tag}`}`;
t.check('apply all keeps the milestone and person', tr?.milestone_id === build.id && tr?.assignee_id === tobi.id, JSON.stringify(tr));
t.check('Build is marked done too', (await sql`select completed_at from milestones where id = ${build.id}`)[0].completed_at !== null);
r = await staff.get(`/team/weekly/${id}`);
x = await staff.submit(`/team/weekly/${id}`, r.html, 'Check the report again', {});
all = await sugg();
t.check('checking again brings nothing back', all.filter((s) => s.status === 'pending').length === 0, JSON.stringify(all.filter((s) => s.status === 'pending').map((s) => s.title)));
r = await staff.get(`/team/weekly/${id}`);
t.check('the record shows the milestone marked done', un(r.html).includes('Milestone marked done'));

// ---- the next draft names the project and the finished milestone
const lastMonday = new Date(Date.parse(today) - 7 * 86_400_000).toISOString().slice(0, 10);
r = await staff.get(`/team/weekly/new?week=${lastMonday}`);
h = un(r.html);
t.check('drafts group finished tasks by client and project', h.includes(`Acme Bakery · ${app}`) && h.includes(`Draw the order screens ${tag}`), h.match(/### [^\n<]*/g)?.join(' | '));
t.check('and include finished milestones', h.includes(`${app}: Design finished`));

// ---- Claude: milestone ids checked, tasks placed in plans only where they fit
const [p2] = await sql`insert into projects (client_id, name) values (${acme.id}, ${`Shop ${tag}`}) returning id`;
const [launch] = await sql`insert into milestones (project_id, position, name) values (${p2.id}, 1, 'Launch') returning id`;
const s = (o) => ({ detail: '', reason: '', client_id: null, task_id: null, assignee_id: null, due_on: null, priority: 'normal', project_id: null, milestone_id: null, assignee_reason: '', ...o });
await claude({ text: JSON.stringify({ suggestions: [
  s({ kind: 'complete_milestone', title: 'x', milestone_id: launch.id, reason: 'Launched the shop' }),
  s({ kind: 'complete_milestone', title: 'gone', milestone_id: 999999 }),
  s({ kind: 'complete_milestone', title: 'already', milestone_id: design.id }),
  s({ kind: 'create_task', title: `Claude placed ${tag}`, client_id: null, project_id: project.id, milestone_id: launch.id, assignee_id: kemi.id, assignee_reason: 'has the Launch tasks' }),
  s({ kind: 'create_task', title: `Claude own ${tag}`, assignee_id: me.id, assignee_reason: 'should be dropped' }),
] }) });
r = await staff.get(`/team/weekly/${id}`);
if (r.html.includes('with Claude')) {
  x = await staff.submit(`/team/weekly/${id}`, r.html, 'with Claude', {});
  all = (await sugg()).filter((q) => q.status === 'pending');
  const cm = all.filter((q) => q.kind === 'complete_milestone');
  t.check('Claude: only an open milestone that exists is kept', cm.length === 1 && cm[0].milestone_id === launch.id && cm[0].project_id === p2.id, JSON.stringify(cm));
  const placed = all.find((q) => q.title === `Claude placed ${tag}`);
  t.check("Claude: a milestone wins over a project that doesn't match it, and sets the client", placed?.project_id === p2.id && placed?.milestone_id === launch.id && placed?.client_id === acme.id, JSON.stringify(placed));
  t.check('Claude: the reason for another person is kept', placed?.assignee_reason === 'has the Launch tasks');
  t.check('Claude: no reason when it is the author', all.find((q) => q.title === `Claude own ${tag}`)?.assignee_reason === null);
} else t.check('Claude is on in the test runner', false, 'no Claude button');

await sql.end();
t.done();
