// Weekly reports and workload: the team's next 7 days on the report page (open tasks, due, meetings from Hub events
// and own calendars within working hours with overlaps counted once, days away, free hours), new-task suggestions
// that pass over someone away or full for someone freer (people on the milestone first) but keep a person the line
// names, and the same figures in what Claude is sent.
// Usage: node report-workload.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const fake = process.env.E2E_FAKE_SITE;
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekdays = Array.from({ length: 7 }, (_, i) => add(today, i)).filter((d) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w >= 1 && w <= 5; });
const text = (h) => un(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const staff = await signInStaff(base, token);
const [me] = await sql`select id, name from users where email = ${adminEmail}`;
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;
const person = async (first) => (await sql`insert into users (email, name, kind, role) values (${`${first}-${tag}@example.test`}, ${`${first}${tag} Test`}, 'staff', 'staff') returning id, name`)[0];
const ada = await person('Ada'), bola = await person('Bola'), cara = await person('Cara');

// A plan where Ada has most of Build's tasks and Bola one.
const app = `Booking app ${tag}`;
const [project] = await sql`insert into projects (client_id, name) values (${acme.id}, ${app}) returning id`;
const [build] = await sql`insert into milestones (project_id, position, name) values (${project.id}, 1, 'Build') returning id`;
const task = async (title, who, due = null) => {
  const [row] = await sql`insert into tasks (title, status, client_id, project_id, milestone_id, assignee_id, due_on) values (${title}, 'todo', ${acme.id}, ${project.id}, ${build.id}, ${who}, ${due}) returning id`;
  await sql`insert into task_assignees (task_id, user_id) values (${row.id}, ${who})`;
};
await task(`Build the calendar ${tag}`, ada.id, add(today, 2));
await task(`Build the forms ${tag}`, ada.id);
await task(`Build the emails ${tag}`, bola.id);

// Ada is away 3 weekdays (her own calendar). Cara has overlapping meetings on one day: Hub events 09:00–12:00 and
// 11:00–13:00 and her own 12:30–14:00 make 5 h; an evening one and a "free" one don't count.
for (const d of weekdays.slice(0, 3)) await sql`insert into calendar_busy (user_id, day, title, busy) values (${ada.id}, ${d}, 'Leave', true)`;
const event = async (who, day, s, e) => {
  const [x] = await sql`insert into calendar_events (title, day, start_time, end_time) values (${`Meeting ${tag}`}, ${day}, ${s}, ${e}) returning id`;
  await sql`insert into calendar_event_people (event_id, user_id) values (${x.id}, ${who})`;
};
await event(cara.id, weekdays[0], '09:00', '12:00');
await event(cara.id, weekdays[0], '11:00', '13:00');
await sql`insert into calendar_busy (user_id, day, start_time, end_time, title, busy) values
  (${cara.id}, ${weekdays[0]}, '12:30', '14:00', 'Own', true), (${cara.id}, ${weekdays[0]}, '18:00', '19:00', 'Evening', true),
  (${cara.id}, ${weekdays[1]}, '09:00', '17:00', 'Free', false)`;
// The author is in meetings all day every weekday: no free time.
for (const d of weekdays) await event(me.id, d, '08:00', '18:00');

const body = [
  '## Backlog', '',
  `### ${app}`,
  `- Add the payment page ${tag}`,
  `- Ada${tag} to fix the date picker ${tag}`, '',
  '### BeamX website',
  `- Write the release notes ${tag}`,
].join('\n');
let r = await staff.get('/team/weekly/new');
let x = await staff.submit('/team/weekly/new', r.html, 'name="body"', { body, week: today });
const id = x.loc?.match(/\/team\/weekly\/(\d+)/)?.[1];
t.check('report saved', !!id, x.loc || msg(x.html));
const sugg = await sql`select * from report_suggestions where report_id = ${id} and kind = 'create_task' order by id`;
const by = (start) => sugg.find((s) => s.title.startsWith(start));

const pay = by('Add the payment page');
t.check("someone away 3 days is passed over for the freest person on the milestone", pay?.assignee_id === bola.id, JSON.stringify(pay));
t.check('…saying why', pay?.assignee_reason === `Ada${tag} is away 3 days in the next week; Bola${tag} has the most free time (40 h, 1 open task)`, pay?.assignee_reason);
const picker = by(`Ada${tag} to fix`);
t.check('a person the line names is kept even when away', picker?.assignee_id === ada.id && picker?.assignee_reason === 'named in the report', JSON.stringify(picker));
const notes = by('Write the release notes');
t.check("an author with no free time is passed over too", notes && notes.assignee_id !== me.id && /^Test has only 0 h free in the next week; .+ has the most free time \(40 h, \d+ open tasks?\)$/.test(notes.assignee_reason ?? ''), JSON.stringify(notes));

// ---- the page
r = await staff.get(`/team/weekly/${id}`);
const page = text(r.html);
const row = (p) => r.html.match(new RegExp(`<tr[^>]*>(?:(?!</tr>).)*?${p.name}(?:(?!</tr>).)*</tr>`))?.[0] ?? '';
const cells = (p) => [...row(p).matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
t.check("the page shows the team's next 7 days", page.includes('The team’s next 7 days') && page.includes('free of 40 h'));
t.check("Ada's row: 2 open, 1 due, away 3 days, 16 h free, marked full", cells(ada).join('|') === `${ada.name}|2|1|0 h|3 d|16 h` && row(ada).includes('is-full'), cells(ada).join('|'));
t.check("Cara's overlapping meetings count once, evening and free ones not at all", cells(cara).join('|') === `${cara.name}|0|0|5 h|–|35 h` && !row(cara).includes('is-full'), cells(cara).join('|'));
t.check("the author's row shows no free time", cells({ name: me.name }).slice(3).join('|') === `${weekdays.length * 8} h|–|0 h`, cells({ name: me.name }).join('|'));
t.check('the reason shows on the suggestion', page.includes(`Suggested person: Ada${tag} is away 3 days in the next week`));

// ---- Claude gets the same figures
await fetch(`${fake}/anthropic/next`, { method: 'POST', body: JSON.stringify({ text: '{"suggestions":[]}' }) });
if (r.html.includes('with Claude')) {
  await staff.submit(`/team/weekly/${id}`, r.html, 'with Claude', {});
  const last = await (await fetch(`${fake}/anthropic/last`)).json();
  const sent = last.body?.messages?.[0]?.content ?? '';
  const content = typeof sent === 'string' ? sent : JSON.stringify(sent);
  t.check('Claude is sent each person\'s next 7 days', content.includes('Team, with their next 7 days') && content.includes(`${ada.id}: ${ada.name} | 2 | 1 | 0 | 3 | 16`) && content.includes(`${cara.id}: ${cara.name} | 0 | 0 | 5 | 0 | 35`), content.slice(content.indexOf('Team, with'), content.indexOf('Team, with') + 400));
  t.check('…and told to pass over people away or full', (last.body?.system ?? '').toString().includes('away 3 or more days') || JSON.stringify(last.body?.system ?? '').includes('away 3 or more days'));
} else t.check('the Claude button is on the report page', false, 'no "with Claude" button');

await sql.end();
t.done();
