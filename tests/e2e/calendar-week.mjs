// The calendar's week view: ?week=<any day> shows that Monday to Sunday, timed entries placed by the hour (side by
// side when they overlap), all-day entries and due dates in the row above, teammates' busy times as separate blocks,
// the grid stretched for early or late entries, and links that keep the week, whose calendar and the filters.
// Usage: node calendar-week.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { makeChecker, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monday = (d) => add(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const mon = monday(add(today, 70)); // a quiet week ten weeks ahead
const wed = add(mon, 2), thu = add(mon, 3);
const text = (h) => un(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const me = await signInStaff(base, token);
const [mine] = await sql`select id, name from users where email = ${adminEmail}`;
const [ada] = await sql`insert into users (email, name, kind, role) values (${`ada-${tag}@example.test`}, ${`Ada ${tag}`}, 'staff', 'staff') returning id, name`;
const tok = randomBytes(32).toString('base64url');
await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at) values (${createHash('sha256').update(tok).digest('hex')}, ${ada.id}, 'invite', now() + interval '1 day')`;

const ev = async (title, day, s, e, people = []) => {
  const [r] = await sql`insert into calendar_events (title, day, start_time, end_time, created_by) values (${title}, ${day}, ${s}, ${e}, ${mine.id}) returning id`;
  for (const p of people) await sql`insert into calendar_event_people (event_id, user_id) values (${r.id}, ${p})`;
  return r.id;
};
const review = await ev(`Review ${tag}`, wed, '10:00', '11:00', [mine.id]);
const overlap = await ev(`Overlap ${tag}`, wed, '10:30', '11:30', [mine.id]);
const later = await ev(`Later ${tag}`, wed, '14:00', '15:00', [mine.id]);
await ev(`Away day ${tag}`, thu, null, null);
await sql`insert into tasks (title, status, priority, assignee_id, due_on, created_by) values (${`Due task ${tag}`}, 'todo', 'normal', ${mine.id}, ${thu}, ${mine.id})`;
// Ada's own calendar: two stretches on Wednesday; mine: one with a title.
await sql`insert into calendar_busy (user_id, day, start_time, end_time, title, busy) values
  (${ada.id}, ${wed}, '09:00', '10:00', 'Ada private', true), (${ada.id}, ${wed}, '09:30', '10:30', 'Ada private 2', true),
  (${ada.id}, ${wed}, '15:00', '16:00', 'Ada private 3', true), (${mine.id}, ${thu}, '12:00', '13:00', ${`My lunch ${tag}`}, true)`;

// ---- the week
let r = await me.get(`/team/calendar?week=${wed}`);
let page = text(r.html);
t.check('?week= with any day shows that Monday to Sunday', r.status === 200 && r.html.includes('class="card wk"') && r.html.includes(`name="week" value="${mon}"`), r.status);
t.check('it has 7 day columns, Monday first', (r.html.match(/role="columnheader"/g) ?? []).length === 7 && r.html.indexOf(`/team/calendar/new?day=${mon}`) < r.html.indexOf(`/team/calendar/new?day=${add(mon, 6)}`));
const title = Number(mon.slice(8));
t.check('the title names the week', new RegExp(`${title}(–| – )`).test(page), page.slice(0, 300));
t.check('Previous and next go a week at a time', r.html.includes(`href="/team/calendar?week=${add(mon, -7)}"`) && r.html.includes(`href="/team/calendar?week=${add(mon, 7)}"`));
t.check('the Week switch is current and Month goes to its month', /aria-current="page"[^>]*>Week<|href="[^"]*week=[^"]*" aria-current="page">Week</.test(r.html) && r.html.includes(`href="/team/calendar?month=${mon.slice(0, 7)}"`));

// 08:00 is the top: 10:00 is 2 × 44px down, an hour is 44px (less 2px of gap).
const block = (label) => r.html.match(new RegExp(`<a[^>]*style="([^"]*)"[^>]*>(?:(?!</a>).)*?${label}`))?.[1] ?? r.html.match(new RegExp(`<span[^>]*wk__ev[^>]*style="([^"]*)"[^>]*>(?:(?!</span></span>).)*?${label}`))?.[1] ?? '';
let st = block(`10:00 Review ${tag}`);
t.check('a timed event sits at its time and length', st.includes('top:88px') && st.includes('height:42px'), st);
// Ada's busy 09:00–10:30 block is in the same column, so the review goes beside it and the 10:30 one under it.
const ov = block(`10:30 Overlap ${tag}`), busyAda = block(`${ada.name} busy 09:00–10:30`);
t.check('overlapping entries share the width, side by side', st.includes('width:calc(50% - 4px)') && st.includes('left:calc(50% + 2px)')
  && busyAda.includes('left:calc(0% + 2px)') && ov.includes('left:calc(0% + 2px)') && ov.includes('width:calc(50% - 4px)'), `${busyAda} | ${st} | ${ov}`);
t.check('one on its own has the full width', block(`14:00 Later ${tag}`).includes('width:calc(100% - 4px)'), block(`14:00 Later ${tag}`));
t.check('events link to their page', r.html.includes(`href="/team/calendar/events/${review}"`) && r.html.includes(`href="/team/calendar/events/${overlap}"`) && r.html.includes(`href="/team/calendar/events/${later}"`));
const allDay = r.html.slice(r.html.indexOf('wk__allday'), r.html.indexOf('wk__body'));
t.check('all-day events and due dates are in the row above', un(allDay).includes(`Away day ${tag}`) && un(allDay).includes(`Due task ${tag}`) && !un(allDay).includes(`Review ${tag}`));
t.check("a teammate's busy times are separate blocks, overlaps merged", un(r.html).includes(`${ada.name} busy 09:00–10:30`) && un(r.html).includes(`${ada.name} busy 15:00–16:00`) && !page.includes('Ada private'));
t.check('my own calendar shows with its title', un(r.html).includes(`12:00 My lunch ${tag}`));
t.check('the week is also a list', page.includes('as a list') && r.html.includes(`id="day-${wed}"`));
t.check('the grid runs 08:00 to 19:00 when nothing is earlier or later', r.html.includes('>08:00<') && r.html.includes('>18:00<') && !r.html.includes('>07:00<') && !r.html.includes('>19:00<'));

// Something early stretches the grid, and everything moves down with it.
await ev(`Early ${tag}`, add(mon, 4), '06:30', '07:00');
r = await me.get(`/team/calendar?week=${mon}`);
t.check('an early event starts the grid sooner', r.html.includes('>06:00<') && block(`10:00 Review ${tag}`).includes('top:176px'), block(`10:00 Review ${tag}`));

// ---- whose calendar and filters
t.check('Team calendar and My calendar keep the week', r.html.includes(`href="/team/calendar?week=${mon}&amp;view=mine"`) && r.html.includes(`href="/team/calendar?week=${mon}"`));
r = await me.get(`/team/calendar?week=${mon}&view=mine`);
t.check("My calendar's week leaves out teammates' busy times", !un(r.html).includes(`${ada.name} busy`) && un(r.html).includes(`10:00 Review ${tag}`));
t.check('…and its arrows stay on My calendar', r.html.includes(`href="/team/calendar?week=${add(mon, 7)}&amp;view=mine"`));
r = await me.get(`/team/calendar?week=${mon}&show=event`);
t.check('filters work in the week too', un(r.html).includes(`Review ${tag}`) && !un(r.html).includes(`Due task ${tag}`) && r.html.includes(`href="/team/calendar?week=${add(mon, 7)}&amp;show=event"`));

// ---- the month still merges busy times into one line a day
r = await me.get(`/team/calendar?month=${wed.slice(0, 7)}`);
t.check('the month view is unchanged: one busy line a day', un(r.html).includes(`${ada.name} busy 09:00–10:30, 15:00–16:00`) && !r.html.includes('class="card wk"'));
t.check('its Week switch opens the first week of that month', r.html.includes(`href="/team/calendar?week=${monday(`${wed.slice(0, 7)}-01`)}"`) || wed.slice(0, 7) === today.slice(0, 7));
r = await me.get('/team/calendar?week=not-a-date');
t.check('a bad week falls back to the month', r.status === 200 && r.html.includes('class="card cal"'));
r = await me.get('/team/calendar');
t.check('this month offers this week', r.html.includes(`href="/team/calendar?week=${monday(today)}"`));

await sql.end();
t.done();
