// People on calendar events: the form's tick boxes (the person adding it ticked to start with), "Who" on the event
// page, events in the "My calendar" and private feed of the people in them only (nobody ticked = the whole team),
// clash warnings from people's own calendars (busy times only, never titles) and other Hub events, and paused people.
// Usage: node event-people.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
/** The ids of the ticked "who's in it" boxes on a page. */
const ticked = (html) => [...html.matchAll(/<input[^>]*name="peopleIds"[^>]*>/g)].filter((m) => /checked/.test(m[0])).map((m) => Number(m[0].match(/value="(\d+)"/)?.[1]));
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const day = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10); // tomorrow
const month = day.slice(0, 7);

async function newStaff(name) {
  const [u] = await sql`insert into users (email, name, kind, role) values (${`${name}-${tag}@example.test`}, ${`${name} ${tag}`}, 'staff', 'staff') returning id, name`;
  const tok = randomBytes(32).toString('base64url');
  await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
    values (${createHash('sha256').update(tok).digest('hex')}, ${u.id}, 'invite', now() + interval '1 day')`;
  return { ...u, s: await signInStaff(base, tok) };
}
async function feedOf(s) {
  const r = await s.get('/team/calendar/subscribe');
  const x = await s.submit('/team/calendar/subscribe', r.html, 'Make', { op: 'new' });
  const link = x.html.match(/value="(http[^"]*\/api\/calendar\/[\w-]+)"/)?.[1];
  return (await (await fetch(base + link.replace(/^https?:\/\/[^/]+/, ''))).text()).replace(/\r\n /g, '');
}

const me = await signInStaff(base, token);
const [mine] = await sql`select id, name from users where email = ${adminEmail}`;
const ada = await newStaff('Ada');
const bola = await newStaff('Bola');

// ---- the form
let r = await me.get(`/team/calendar/new?day=${day}`);
t.check('the form has a tick box per active team member', r.html.includes(`name="peopleIds" value="${ada.id}"`) && r.html.includes(`name="peopleIds" value="${bola.id}"`));
t.check('the person adding it is ticked to start with', ticked(r.html).join() === String(mine.id), JSON.stringify(ticked(r.html)));
const form = r.html;
const add = (fields) => me.submit('/team/calendar/new', form, 'name="startTime"', { clientId: '', location: '', notes: '', endTime: '', ...fields });

let x = await add({ title: `Planning ${tag}`, day, startTime: '10:00', endTime: '11:00', peopleIds: [String(mine.id), String(ada.id)] });
const planning = x.loc?.match(/event=(\d+)/)?.[1];
t.check('an event with people is added (no clashes: back to the month)', !!planning && x.loc.startsWith('/team/calendar?'), x.loc || msg(x.html));
t.check('its people are stored', (await sql`select user_id from calendar_event_people where event_id = ${planning} order by user_id`).map((p) => p.user_id).join() === [mine.id, ada.id].sort((a, b) => a - b).join());
x = await add({ title: `Office closed ${tag}`, day, startTime: '', endTime: '' });
const closed = x.loc?.match(/event=(\d+)/)?.[1];
t.check('an event with nobody ticked is added', !!closed && (await sql`select 1 from calendar_event_people where event_id = ${closed}`).length === 0);
x = await add({ title: `Bad ${tag}`, day, startTime: '', peopleIds: ['999999'] });
t.check('someone who is not on the team is refused', msg(x.html).includes('Choose active team members'), msg(x.html));

r = await me.get(`/team/calendar/events/${planning}`);
t.check('the event page says who is in it', un(r.html).includes(`Who: ${[ada.name, mine.name].sort().join(', ')}`) || un(r.html).replace(/<[^>]+>/g, '').includes(`Who: ${[ada.name, mine.name].sort().join(', ')}`));
r = await me.get(`/team/calendar/events/${closed}`);
t.check('…or that it is for the whole team', un(r.html).replace(/<[^>]+>/g, '').includes('Who: The whole team'));

// ---- whose calendar
r = await bola.s.get(`/team/calendar?month=${month}`);
t.check('the team calendar shows every event, with who is in it', un(r.html).includes(`10:00 Planning ${tag}`) && un(r.html).includes(`Office closed ${tag}`) && un(r.html).includes('Whole team'));
r = await bola.s.get(`/team/calendar?month=${month}&view=mine`);
t.check("My calendar leaves out events I'm not in", !un(r.html).includes(`Planning ${tag}`));
t.check('…but keeps whole-team events', un(r.html).includes(`Office closed ${tag}`));
r = await ada.s.get(`/team/calendar?month=${month}&view=mine`);
t.check("My calendar has events I'm in", un(r.html).includes(`10:00 Planning ${tag}`));

let feed = await feedOf(bola.s);
t.check("a private feed leaves out events the person isn't in, keeps whole-team ones", !feed.includes(`Planning ${tag}`) && feed.includes(`Office closed ${tag}`));
feed = await feedOf(ada.s);
t.check('…and has the ones they are in', feed.includes(`Planning ${tag}`));

// ---- clashes
// Ada's own calendar: busy 10:30–11:30 (a private title), a free entry, and Bola busy all day.
await sql`insert into calendar_busy (user_id, day, start_time, end_time, title, busy) values
  (${ada.id}, ${day}, '10:30', '11:30', ${`Secret appt ${tag}`}, true),
  (${ada.id}, ${day}, '10:00', '12:00', ${`Free thing ${tag}`}, false),
  (${bola.id}, ${day}, null, null, ${`Bola leave ${tag}`}, true)`;
x = await add({ title: `Client call ${tag}`, day, startTime: '10:15', endTime: '10:45', peopleIds: [String(ada.id), String(bola.id)] });
const call = x.loc?.match(/events\/(\d+)/)?.[1];
t.check('with a clash, saving goes to the event page', !!call && x.loc.includes('did=added'), x.loc || msg(x.html));
r = await me.get(x.loc);
const page = un(r.html).replace(/<[^>]+>/g, '');
t.check('it says it was added and warns', page.includes('Event added.') && page.includes('Heads up: people in it are busy then.'));
t.check("it names a busy time from someone's own calendar", page.includes(`${ada.name}: busy 10:30–11:30 in their own calendar`), page.match(/Heads up[\s\S]{0,400}/)?.[0]);
t.check('…an all-day one', page.includes(`${bola.name}: busy all day in their own calendar`));
t.check('…and another Hub event they are in', page.includes(`${ada.name}: also in "Planning ${tag}" (10:00–11:00)`));
t.check("…but never the title from their own calendar, nor free entries", !page.includes(`Secret appt ${tag}`) && !page.includes(`Free thing ${tag}`) && !page.includes('10:00–12:00'));
r = await me.get(`/team/calendar/events/${planning}`);
t.check('the other event warns about the new one too', un(r.html).replace(/<[^>]+>/g, '').includes(`${ada.name}: also in "Client call ${tag}" (10:15–10:45)`));

x = await add({ title: `Later ${tag}`, day, startTime: '15:00', endTime: '16:00', peopleIds: [String(ada.id)] });
t.check('no clash: no warning, back to the month', x.loc?.startsWith('/team/calendar?'), x.loc);
x = await add({ title: `All day thing ${tag}`, day, startTime: '', peopleIds: [String(ada.id)] });
t.check('an all-day event is not checked for clashes', x.loc?.startsWith('/team/calendar?'), x.loc);

// ---- editing
r = await me.get(`/team/calendar/events/${call}`);
t.check('the edit form has the people ticked', ticked(r.html).sort().join() === [ada.id, bola.id].sort().join(), JSON.stringify(ticked(r.html)));
await sql`update users set active = false where id = ${ada.id}`;
r = await me.get(`/team/calendar/events/${call}`);
t.check('a paused person already in it is still listed', ticked(r.html).includes(ada.id), r.status + ' ' + (r.html.match(/<input[^>]*peopleIds[^>]*>/g) ?? []).join(' '));
x = await me.submit(`/team/calendar/events/${call}`, r.html, 'name="startTime"', { title: `Client call ${tag}`, day, startTime: '13:00', endTime: '13:30', clientId: '', location: '', notes: '', peopleIds: [String(ada.id)] });
t.check('…and stays when saved', x.loc?.includes('did=saved') && (await sql`select 1 from calendar_event_people where event_id = ${call} and user_id = ${ada.id}`).length === 1, x.loc || msg(x.html));
x = await me.submit('/team/calendar/new', form, 'name="startTime"', { title: `Paused ${tag}`, day, startTime: '', endTime: '', clientId: '', location: '', notes: '', peopleIds: [String(ada.id)] });
t.check('a paused person cannot be added to another event', msg(x.html).includes('Choose active team members'), msg(x.html));
await sql`update users set active = true where id = ${ada.id}`;
r = await me.get(`/team/calendar/events/${call}`);
x = await me.submit(`/team/calendar/events/${call}`, r.html, 'name="startTime"', { title: `Client call ${tag}`, day, startTime: '13:00', endTime: '13:30', clientId: '', location: '', notes: '' });
t.check('unticking everyone makes it a whole-team event', (await sql`select 1 from calendar_event_people where event_id = ${call}`).length === 0, x.loc || msg(x.html));

// ---- deleting
r = await me.get(`/team/calendar/events/${planning}`);
x = await me.submit(`/team/calendar/events/${planning}`, r.html, 'Delete event');
t.check('deleting an event removes its people too', x.loc?.includes('did=deleted') && (await sql`select 1 from calendar_event_people where event_id = ${planning}`).length === 0, x.loc || msg(x.html));

await sql.end();
t.done();
