// Several people on one task: the task form's tick boxes, assignment emails to the people added, "My tasks" and the
// person filter for each of them, avatars on the board, "Take it" only on unassigned tasks, and the calendar feed.
// Usage: node task-assignees.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { emailLog, makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

async function newStaff(name) {
  const [u] = await sql`insert into users (email, name, kind, role) values (${`${name}-${tag}@example.test`}, ${`${name} ${tag}`}, 'staff', 'staff') returning id`;
  const tok = randomBytes(32).toString('base64url');
  await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
    values (${createHash('sha256').update(tok).digest('hex')}, ${u.id}, 'invite', now() + interval '1 day')`;
  return { id: u.id, name: `${name} ${tag}`, s: await signInStaff(base, tok) };
}

const admin = await signInStaff(base, token);
const [me] = await sql`select id from users where email = ${adminEmail}`;
const ada = await newStaff('ada');
const ben = await newStaff('ben');
t.check('admin and two staff signed in', ada.s.jar.has('hub_session') && ben.s.jar.has('hub_session'));

const title = `Shared launch ${tag}`;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const fields = { description: '', status: 'todo', priority: 'normal', dueOn: today, clientId: '', requestId: '', showToClient: 'on' };
const assigned = async (id) => (await sql`select user_id from task_assignees where task_id = ${id} order by created_at, user_id`).map((r) => r.user_id);

// ---- create with two people
let r = await admin.get('/team/tasks/new');
t.check('the form has a tick box per person', r.html.includes('name="assigneeIds"') && un(r.html).includes(ada.name) && un(r.html).includes(ben.name));
let at = (await emailLog()).at;
let x = await admin.submit('/team/tasks/new', r.html, 'name="title"', { ...fields, title, assigneeIds: [String(ada.id), String(ben.id)] });
t.check('the task is saved', x.loc?.includes('/team/tasks'), x.loc || msg(x.html));
const [task] = await sql`select id, assignee_id from tasks where title = ${title}`;
t.check('both people are on it', task && (await assigned(task.id)).sort().join() === [ada.id, ben.id].sort().join(), JSON.stringify(await assigned(task?.id ?? 0)));
t.check('the first person ticked is the lead', task?.assignee_id === ada.id);
let mails = (await emailLog(at)).lines.filter((l) => l.includes(`Assigned to you: ${title}`));
t.check('each of them is emailed', mails.some((l) => l.includes(`ada-${tag}@`)) && mails.some((l) => l.includes(`ben-${tag}@`)) && mails.length === 2, mails.join('\n'));

// ---- the board
for (const p of [ada, ben]) {
  r = await p.s.get('/team/tasks?who=mine');
  t.check(`it is in ${p.name.split(' ')[0]}'s "My tasks"`, un(r.html).includes(title));
}
r = await admin.get(`/team/tasks?who=${ben.id}`);
t.check('the person filter finds it for the second person too', un(r.html).includes(title));
r = await admin.get('/team/tasks?who=none');
t.check('it is not unassigned', !un(r.html).includes(title));
r = await admin.get('/team/tasks');
const card = un(r.html).split('<article').find((c) => c.includes(title)) ?? '';
t.check('the card shows both avatars and no "Take it"', card.includes(`title="${ada.name}"`) && card.includes(`title="${ben.name}"`) && !card.includes('Take it'));

// ---- the task page keeps both ticked; change the people
r = await admin.get(`/team/tasks/${task.id}`);
const ticked = [...r.html.matchAll(/<input[^>]*name="assigneeIds"[^>]*>/g)].filter((m) => /checked/.test(m[0])).map((m) => Number(m[0].match(/value="(\d+)"/)?.[1]));
t.check('the edit form has both ticked', ticked.sort().join() === [ada.id, ben.id].sort().join(), JSON.stringify(ticked));
at = (await emailLog()).at;
x = await admin.submit(`/team/tasks/${task.id}`, r.html, 'name="title"', { ...fields, title, assigneeIds: [String(ben.id), String(me.id)] });
t.check('the change is saved', /Task saved/.test(msg(x.html)), msg(x.html));
t.check('Ada is off and the admin is on', (await assigned(task.id)).sort().join() === [ben.id, me.id].sort().join());
t.check('the lead follows the first ticked person', (await sql`select assignee_id from tasks where id = ${task.id}`)[0]?.assignee_id === ben.id);
mails = (await emailLog(at)).lines.filter((l) => l.includes(`Assigned to you: ${title}`));
t.check('nobody already on it, and not the person saving, is emailed again', mails.length === 0, mails.join('\n'));
r = await ada.s.get('/team/tasks?who=mine');
t.check('it has left Ada\'s "My tasks"', !un(r.html).includes(title));

// ---- the calendar feed of someone who is not the lead
const feedTok = randomBytes(24).toString('base64url');
await sql`update users set calendar_token_hash = ${createHash('sha256').update(feedTok).digest('hex')} where id = ${me.id}`;
const feed = await (await fetch(`${base}/api/calendar/${feedTok}.ics`)).text();
t.check('the task is in the feed of a second assignee', feed.includes(`Shared launch ${tag}`));

// ---- a bad person is refused
r = await admin.get(`/team/tasks/${task.id}`);
x = await admin.submit(`/team/tasks/${task.id}`, r.html, 'name="title"', { ...fields, title, assigneeIds: [String(ben.id), '999999'] });
t.check('an unknown person is refused', /active team members/.test(msg(x.html)), msg(x.html));
t.check('and nothing changed', (await assigned(task.id)).sort().join() === [ben.id, me.id].sort().join());

// ---- nobody, then "Take it"
r = await admin.get(`/team/tasks/${task.id}`);
x = await admin.submit(`/team/tasks/${task.id}`, r.html, 'name="title"', { ...fields, title });
t.check('unticking everyone leaves it unassigned', (await assigned(task.id)).length === 0 && (await sql`select assignee_id from tasks where id = ${task.id}`)[0]?.assignee_id === null);
r = await ada.s.get('/team/tasks?who=none');
t.check('it shows as unassigned', un(r.html).includes(title));
const takeForm = (r.html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes('Take it') && new RegExp(`name="id" value="${task.id}"`).test(f));
t.check('its card offers "Take it"', !!takeForm);
if (takeForm) await ada.s.submit('/team/tasks?who=none', r.html, takeForm, {});
r = await ada.s.get('/team/tasks?who=mine');
t.check('"Take it" puts Ada on it alone', un(r.html).includes(title) && (await assigned(task.id)).join() === String(ada.id));

// ---- a task from a request still takes one person
const [req] = await sql`select r.id from requests r order by r.id desc limit 1`;
if (req) {
  r = await admin.get(`/team/requests/${req.id}`);
  if (r.html.includes('name="assigneeId"')) {
    x = await admin.submit(`/team/requests/${req.id}`, r.html, 'name="assigneeId"', { title: `From request ${tag}`, dueOn: '', assigneeId: String(ben.id) });
    const [fr] = await sql`select id from tasks where title = ${`From request ${tag}`}`;
    t.check('a task made from a request has its one assignee', fr && (await assigned(fr.id)).join() === String(ben.id));
  }
}

await sql.end();
t.done();
