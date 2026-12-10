// Calendar events that aren't tasks (add, show, edit, delete) and each person's private calendar feed (iCalendar)
// for Zoho, Google or Outlook: only with the current link, only for active staff, with their own tasks only.
// Usage: node calendar-events.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const month = today.slice(0, 7);

const staff = await signInStaff(base, token);
const [me] = await sql`select id from users where email = ${adminEmail}`;
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;

// ---- add
let r = await staff.get('/team/calendar');
t.check('the calendar has an "Add event" button', r.html.includes('href="/team/calendar/new"') && r.html.includes('Add event'));
t.check('each day links to adding an event on it', r.html.includes(`href="/team/calendar/new?day=${today}"`));
r = await staff.get(`/team/calendar/new?day=${today}`);
t.check('the form starts on the chosen day', r.html.includes(`value="${today}"`));
let x = await staff.submit('/team/calendar/new', r.html, 'name="startTime"', { title: `Team meeting ${tag}`, day: today, startTime: '14:00', endTime: '13:00', clientId: '', location: '', notes: '' });
t.check('an end before the start is refused', msg(x.html).includes('end time must be after'), msg(x.html));
x = await staff.submit('/team/calendar/new', r.html, 'name="startTime"', { title: `Team meeting ${tag}`, day: today, startTime: '', endTime: '11:00', clientId: '', location: '', notes: '' });
t.check('an end time alone is refused', msg(x.html).includes('Add a start time'), msg(x.html));
x = await staff.submit('/team/calendar/new', r.html, 'name="startTime"', { title: `Team meeting ${tag}`, day: today, startTime: '14:00', endTime: '15:30', clientId: String(acme.id), location: 'https://meet.example.test/abc', notes: 'Agenda, roadmap; demo' });
const id = x.loc?.match(/event=(\d+)/)?.[1];
t.check('event added', !!id && x.loc.includes('did=added'), x.loc || msg(x.html));
x = await staff.submit('/team/calendar/new', r.html, 'name="startTime"', { title: `Day off ${tag}`, day: today, startTime: '', endTime: '', clientId: '', location: '', notes: '' });
const allDayId = x.loc?.match(/event=(\d+)/)?.[1];
t.check('an all-day event can be added', !!allDayId, x.loc || msg(x.html));

r = await staff.get(`/team/calendar?month=${month}&did=added`);
t.check('the calendar says it was added', un(r.html).includes('Event added.'));
t.check('it shows on its day with its time', un(r.html).includes(`14:00 Team meeting ${tag}`) && r.html.includes(`href="/team/calendar/events/${id}"`));
t.check('the all-day one shows without a time', un(r.html).includes(`Day off ${tag}`));
r = await staff.get(`/team/calendar?month=${month}&show=task`);
t.check('the Events filter can hide them', !un(r.html).includes(`Team meeting ${tag}`));

// ---- view and edit
r = await staff.get(`/team/calendar/events/${id}`);
t.check('the event page shows time, client and link', r.status === 200 && un(r.html).includes('14:00–15:30') && r.html.includes('Acme Bakery') && r.html.includes('href="https://meet.example.test/abc"'));
x = await staff.submit(`/team/calendar/events/${id}`, r.html, 'name="startTime"', { title: `Team meeting ${tag}`, day: today, startTime: '16:00', endTime: '', clientId: String(acme.id), location: 'Office', notes: '' });
t.check('event saved', x.loc?.includes('did=saved'), x.loc || msg(x.html));
const [row] = await sql`select to_char(start_time, 'HH24:MI') as s, end_time, location from calendar_events where id = ${id}`;
t.check('the change is stored', row.s === '16:00' && row.end_time === null && row.location === 'Office', JSON.stringify(row));

// ---- the feed
r = await staff.get('/team/calendar/subscribe');
t.check('the subscribe page opens', r.status === 200 && r.html.includes('Make my calendar link'));
x = await staff.submit('/team/calendar/subscribe', r.html, 'Make', { op: 'new' });
const feed = x.html.match(/value="(http[^"]*\/api\/calendar\/[\w-]+)"/)?.[1];
t.check('a link is made and shown once', !!feed, msg(x.html));
const feedPath = feed?.replace(/^https?:\/\/[^/]+/, '');
const [{ calendar_token_hash: stored }] = await sql`select calendar_token_hash from users where id = ${me.id}`;
t.check('only a hash is stored', stored && !feed.includes(stored));

const [myTask] = await sql`insert into tasks (title, status, priority, assignee_id, due_on, created_by) values (${`My feed task ${tag}`}, 'todo', 'normal', ${me.id}, ${today}, ${me.id}) returning id`;
await sql`insert into task_assignees (task_id, user_id) values (${myTask.id}, ${me.id})`;
const [other] = await sql`insert into users (email, name, kind, role) values (${`other-${tag}@example.test`}, 'Other Person', 'staff', 'staff') returning id`;
const [theirTask] = await sql`insert into tasks (title, status, priority, assignee_id, due_on, created_by) values (${`Their feed task ${tag}`}, 'todo', 'normal', ${other.id}, ${today}, ${me.id}) returning id`;
await sql`insert into task_assignees (task_id, user_id) values (${theirTask.id}, ${other.id})`;

let res = await fetch(base + feedPath);
let ics = await res.text();
t.check('the feed is a calendar file', res.status === 200 && res.headers.get('content-type')?.startsWith('text/calendar') && ics.startsWith('BEGIN:VCALENDAR'));
const unfolded = ics.replace(/\r\n /g, '');
t.check('it has the timed event in UTC (16:00 Lagos = 15:00Z), an hour long', unfolded.includes(`SUMMARY:Team meeting ${tag} · Acme Bakery`) && unfolded.includes(`DTSTART:${today.replace(/-/g, '')}T150000Z`) && unfolded.includes(`DTEND:${today.replace(/-/g, '')}T160000Z`));
t.check('the all-day event is a date', unfolded.includes(`SUMMARY:Day off ${tag}`) && unfolded.includes(`DTSTART;VALUE=DATE:${today.replace(/-/g, '')}`));
t.check('it has my task', unfolded.includes(`Task due: My feed task ${tag}`));
t.check("it doesn't have someone else's task", !unfolded.includes(`Their feed task ${tag}`));
t.check('lines are folded at 75 bytes and end in CRLF', ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75) && !/[^\r]\n/.test(ics));
t.check('a wrong link is not found', (await fetch(`${base}/api/calendar/${'x'.repeat(32)}`)).status === 404);

// a new link replaces the old one
r = await staff.get('/team/calendar/subscribe');
t.check('the page now offers a new link', r.html.includes('Make a new link') && r.html.includes('Turn off my link'));
x = await staff.submit('/team/calendar/subscribe', r.html, 'Make', { op: 'new' });
const feed2 = x.html.match(/value="(http[^"]*\/api\/calendar\/[\w-]+)"/)?.[1];
t.check('the old link stops working', feed2 && feed2 !== feed && (await fetch(base + feedPath)).status === 404);
const feed2Path = feed2.replace(/^https?:\/\/[^/]+/, '');
t.check('the new one works', (await fetch(base + feed2Path)).status === 200);

// paused staff lose the feed
await sql`update users set active = false where id = ${me.id}`;
t.check("a paused person's link stops working", (await fetch(base + feed2Path)).status === 404);
await sql`update users set active = true where id = ${me.id}`;

// turn off
r = await staff.get('/team/calendar/subscribe');
x = await staff.submit('/team/calendar/subscribe', r.html, 'Turn off my link', { op: 'stop' });
t.check('turning it off stops the link', msg(x.html).includes('is off') && (await fetch(base + feed2Path)).status === 404, msg(x.html));

// ---- delete
r = await staff.get(`/team/calendar/events/${allDayId}`);
x = await staff.submit(`/team/calendar/events/${allDayId}`, r.html, 'Delete event', {});
t.check('event deleted', x.loc?.includes('did=deleted') && (await sql`select id from calendar_events where id = ${allDayId}`).length === 0, x.loc || msg(x.html));

await sql`delete from tasks where id in (${myTask.id}, ${theirTask.id})`;
await sql`delete from users where id = ${other.id}`;
await sql.end();
t.done();
