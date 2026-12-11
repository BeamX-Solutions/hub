// Team members' own calendars in Hub (several each, up to 5): pasting a private iCal link (only Google/Zoho/Outlook/iCloud, the tests' fake
// site standing in), reading it (time zones, repeats with a skipped and a moved date, all-day and overnight events,
// free and cancelled ones), "My calendar" with titles, teammates seeing only busy times, the 15-minute refresh from
// the uptime cron, a failed read keeping what Hub had, the person's own feed not echoing it back, and removing one.
// Usage: node calendar-sync.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, cronSecret, adminEmail] = process.argv.slice(2);
const fake = process.env.E2E_FAKE_SITE;
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const ymd = (d) => d.replace(/-/g, '');
// A Lagos time (UTC+1) as an iCalendar UTC time.
const z = (d, hhmm) => new Date(Date.parse(`${d}T${hhmm}:00+01:00`)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const month = (d) => d.slice(0, 7);

const ics = (extra = '') => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN',
  'BEGIN:VTIMEZONE', 'TZID:Custom Zone', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0300', 'END:STANDARD', 'END:VTIMEZONE',
  // Tokyo is UTC+9 all year: 18:00 there is 10:00 in Lagos.
  'BEGIN:VEVENT', `UID:dentist-${tag}`, `DTSTART;TZID=Asia/Tokyo:${ymd(today)}T180000`, `DTEND;TZID=Asia/Tokyo:${ymd(today)}T190000`, `SUMMARY:Dentist ${tag}`, 'LOCATION:Lekki clinic', 'END:VEVENT',
  // Every day for 5 days at 09:00 Lagos; the 2nd is skipped and the 3rd moved to 14:00.
  'BEGIN:VEVENT', `UID:standup-${tag}`, `DTSTART:${z(today, '09:00')}`, `DTEND:${z(today, '09:30')}`, 'RRULE:FREQ=DAILY;COUNT=5', `EXDATE:${z(day(1), '09:00')}`, `SUMMARY:Standup ${tag}`, 'END:VEVENT',
  'BEGIN:VEVENT', `UID:standup-${tag}`, `RECURRENCE-ID:${z(day(2), '09:00')}`, `DTSTART:${z(day(2), '14:00')}`, `DTEND:${z(day(2), '14:30')}`, `SUMMARY:Standup moved ${tag}`, 'END:VEVENT',
  // An Outlook-style zone Intl doesn't know, defined in the file: 16:00 at UTC+3 is 14:00 in Lagos.
  'BEGIN:VEVENT', `UID:custom-${tag}`, `DTSTART;TZID=Custom Zone:${ymd(day(3))}T160000`, `DTEND;TZID=Custom Zone:${ymd(day(3))}T170000`, `SUMMARY:Custom zone ${tag}`, 'END:VEVENT',
  'BEGIN:VEVENT', `UID:leave-${tag}`, `DTSTART;VALUE=DATE:${ymd(day(5))}`, `DTEND;VALUE=DATE:${ymd(day(7))}`, `SUMMARY:Leave ${tag}`, 'END:VEVENT',
  'BEGIN:VEVENT', `UID:flight-${tag}`, `DTSTART:${z(day(8), '22:00')}`, `DTEND:${z(day(9), '02:00')}`, `SUMMARY:Flight ${tag}`, 'END:VEVENT',
  'BEGIN:VEVENT', `UID:focus-${tag}`, `DTSTART:${z(today, '15:00')}`, `DTEND:${z(today, '16:00')}`, 'TRANSP:TRANSPARENT', `SUMMARY:Focus free ${tag}`, 'END:VEVENT',
  'BEGIN:VEVENT', `UID:cancelled-${tag}`, `DTSTART:${z(today, '17:00')}`, `DTEND:${z(today, '18:00')}`, 'STATUS:CANCELLED', `SUMMARY:Cancelled ${tag}`, 'END:VEVENT',
  'BEGIN:VEVENT', `UID:old-${tag}`, 'DTSTART:20200101T090000Z', 'DTEND:20200101T100000Z', `SUMMARY:Long ago ${tag}`, 'END:VEVENT',
  extra,
  'END:VCALENDAR', '',
].filter(Boolean).join('\r\n');
const put = (name, body) => fetch(`${fake}/ics/${name}`, { method: 'PUT', body });
const cron = () => fetch(`${base}/api/cron/uptime`, { headers: { authorization: `Bearer ${cronSecret}` } }).then((r) => r.json());

async function newStaff(name) {
  const [u] = await sql`insert into users (email, name, kind, role) values (${`${name}-${tag}@example.test`}, ${`${name} ${tag}`}, 'staff', 'staff') returning id, name`;
  const tok = randomBytes(32).toString('base64url');
  await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
    values (${createHash('sha256').update(tok).digest('hex')}, ${u.id}, 'invite', now() + interval '1 day')`;
  return { ...u, s: await signInStaff(base, tok) };
}

const me = await signInStaff(base, token);
const [mine] = await sql`select id, name from users where email = ${adminEmail}`;
const ada = await newStaff('Ada');
const calName = `me-${tag}.ics`;
const calUrl = `${fake}/ics/${calName}`;
await put(calName, ics());

// ---- the link
let r = await me.get('/team/calendar');
t.check('the calendar offers to connect my calendar', r.html.includes('href="/team/calendar/subscribe"') && r.html.includes('Connect my calendar'));
t.check('it has Team calendar and My calendar tabs', un(r.html).includes('Team calendar') && r.html.includes('view=mine'));
r = await me.get('/team/calendar/subscribe');
t.check('the page has the "Your calendar in Hub" form', r.status === 200 && r.html.includes('Your calendars in Hub') && r.html.includes('name="url"'));
const submit = (fields) => me.submit('/team/calendar/subscribe', r.html, 'name="url"', fields);

let x = await submit({ op: 'add', url: 'https://example.com/calendar.ics' });
t.check('a link from another site is refused', msg(x.html).includes('Google Calendar, Zoho Calendar, Outlook and iCloud'), msg(x.html));
x = await submit({ op: 'add', url: 'http://10.0.0.1/basic.ics' });
t.check('a private-network address is refused', msg(x.html).includes('Google Calendar, Zoho Calendar'), msg(x.html));
x = await submit({ op: 'add', url: 'https://user:pw@calendar.google.com/x.ics' });
t.check('a link with a password in it is refused', msg(x.html).includes('username and password'), msg(x.html));
x = await submit({ op: 'add', url: `${fake}/ics/missing-${tag}.ics` });
t.check("a link that doesn't exist is refused, and nothing is saved", msg(x.html).includes("doesn't exist")
  && (await sql`select 1 from calendar_sources where user_id = ${mine.id}`).length === 0, msg(x.html));
x = await submit({ op: 'add', url: `${fake}/applog` });
t.check('a page that is not a calendar is refused', msg(x.html).includes("didn't return a calendar"), msg(x.html));
x = await submit({ op: 'refresh', sourceId: '999999' });
t.check('"Update now" on a calendar that isn\'t connected says so', msg(x.html).includes('no longer connected'), msg(x.html));

x = await submit({ op: 'add', name: 'Zoho', url: calUrl });
t.check('the calendar connects and says how much it found', /^Zoho connected\. Hub found \d+ entries/.test(msg(x.html)), msg(x.html));
const [src] = await sql`select * from calendar_sources where user_id = ${mine.id}`;
t.check('the link is stored encrypted, with only the host in the clear', src && !src.url_enc.includes('/ics/') && src.url_enc.startsWith('v1:') && src.host === '127.0.0.1' && src.name === 'Zoho');
x = await submit({ op: 'add', name: 'Again', url: calUrl });
t.check('the same calendar twice is refused', msg(x.html).includes('already connected'), msg(x.html));

// ---- what was read
const rows = await sql`select day::text as day, to_char(start_time, 'HH24:MI') as s, to_char(end_time, 'HH24:MI') as e, title, location, busy
  from calendar_busy where user_id = ${mine.id} order by day, start_time nulls first`;
const has = (d, s, e, title) => rows.some((w) => w.day === d && w.s === s && w.e === e && w.title === title);
t.check('a time zone is converted (18:00 Tokyo = 10:00 Lagos), with its place', has(today, '10:00', '11:00', `Dentist ${tag}`) && rows.find((w) => w.title === `Dentist ${tag}`)?.location === 'Lekki clinic', JSON.stringify(rows.filter((w) => w.title.startsWith('Dentist'))));
t.check('a UTC repeat is in Lagos time', has(today, '09:00', '09:30', `Standup ${tag}`) && has(day(3), '09:00', '09:30', `Standup ${tag}`) && has(day(4), '09:00', '09:30', `Standup ${tag}`));
t.check('the skipped date is left out', !rows.some((w) => w.day === day(1) && w.title.startsWith('Standup')));
t.check('the moved date is at its new time with its new title', has(day(2), '14:00', '14:30', `Standup moved ${tag}`) && !has(day(2), '09:00', '09:30', `Standup ${tag}`));
t.check('the repeat stops after 5 times', !rows.some((w) => w.day === day(5) && w.title.startsWith('Standup')));
t.check("a zone only the file defines is used (16:00 at +3 = 14:00)", has(day(3), '14:00', '15:00', `Custom zone ${tag}`), JSON.stringify(rows.filter((w) => w.title.startsWith('Custom'))));
t.check('an all-day event covers each of its days, not the end date', has(day(5), null, null, `Leave ${tag}`) && has(day(6), null, null, `Leave ${tag}`) && !rows.some((w) => w.day === day(7) && w.title.startsWith('Leave')));
t.check('an overnight event is split at midnight', has(day(8), '22:00', '24:00', `Flight ${tag}`) && has(day(9), '00:00', '02:00', `Flight ${tag}`), JSON.stringify(rows.filter((w) => w.title.startsWith('Flight'))));
t.check('a "free" event is kept but not busy', rows.some((w) => w.title === `Focus free ${tag}` && w.busy === false));
t.check('cancelled and long-past events are left out', !rows.some((w) => w.title.startsWith('Cancelled') || w.title.startsWith('Long ago')));

// ---- my view
r = await me.get(`/team/calendar?month=${month(today)}&view=mine`);
t.check('My calendar shows my appointments with titles', un(r.html).includes(`10:00 Dentist ${tag}`) && un(r.html).includes(`Focus free ${tag}`));
t.check('they are marked as from my own calendar and are not links', /<span class="cal-ev cal-ev--outside"[^>]*><span class="cal-ev__dot"[^>]*><\/span><span class="cal-ev__text">10:00 Dentist/.test(r.html) && un(r.html).includes('from your Zoho calendar'));
r = await me.get(`/team/calendar?month=${month(today)}`);
t.check('the team calendar shows my own with titles too', un(r.html).includes(`10:00 Dentist ${tag}`));

// ---- a teammate's view
r = await ada.s.get(`/team/calendar?month=${month(today)}`);
const page = un(r.html);
t.check("a teammate sees I'm busy, with times merged per day", page.includes(`${mine.name} busy 09:00–09:30, 10:00–11:00`), page.match(new RegExp(`${mine.name} busy[^<"]*`))?.[0]);
t.check("…but never my titles or places, not even in the page data", !page.includes(`Dentist ${tag}`) && !page.includes('Lekki clinic') && !page.includes(`Standup ${tag}`));
t.check("…and not my free events", !page.includes(`Focus free ${tag}`));
t.check('busy entries look different and say where they come from', r.html.includes('cal-ev--busy') && page.includes('from their own calendar'));
r = await ada.s.get(`/team/calendar?month=${month(day(5))}`);
t.check('an all-day event shows as busy all day', un(r.html).includes(`${mine.name} busy all day`));
r = await ada.s.get(`/team/calendar?month=${month(today)}&view=mine`);
t.check("the teammate's My calendar doesn't have me in it", !un(r.html).includes(`${mine.name} busy`));
r = await ada.s.get(`/team/calendar?month=${month(today)}&show=task`);
t.check('the "Own calendars" filter can hide them', !un(r.html).includes(`${mine.name} busy`));

// ---- a second calendar
const cal2 = `google-${tag}.ics`;
await put(cal2, ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `UID:gym-${tag}`, `DTSTART:${z(today, '11:00')}`, `DTEND:${z(today, '12:00')}`, `SUMMARY:Gym ${tag}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'));
r = await me.get('/team/calendar/subscribe');
t.check('with one connected, the page offers to add another', un(r.html).includes('Add another calendar') && r.html.includes('name="url"'));
x = await me.submit('/team/calendar/subscribe', r.html, 'name="url"', { op: 'add', name: 'Google', url: `${fake}/ics/${cal2}` });
t.check('a second calendar connects', /^Google connected\. Hub found 1 entry/.test(msg(x.html)), msg(x.html));
const [zoho, google] = await sql`select id from calendar_sources where user_id = ${mine.id} order by id`;
t.check('both are kept, each with its own entries', !!google && (await sql`select 1 from calendar_busy where source_id = ${google.id}`).length === 1
  && (await sql`select 1 from calendar_busy where source_id = ${zoho.id}`).length > 5);
r = await me.get(`/team/calendar?month=${month(today)}&view=mine`);
t.check('My calendar shows both, each saying which calendar', un(r.html).includes(`11:00 Gym ${tag}`) && un(r.html).includes('from your Google calendar') && un(r.html).includes('from your Zoho calendar'));
r = await ada.s.get(`/team/calendar?month=${month(today)}`);
t.check('a teammate sees one busy line with times from both merged', un(r.html).includes(`${mine.name} busy 09:00–09:30, 10:00–12:00`), un(r.html).match(new RegExp(`${mine.name} busy[^<"]*`))?.[0]);
t.check('…still without titles', !un(r.html).includes(`Gym ${tag}`));

// Someone else can't touch my calendars, even with the id.
r = await ada.s.get('/team/calendar/subscribe');
x = await ada.s.submit('/team/calendar/subscribe', r.html, 'name="url"', { op: 'remove', sourceId: String(zoho.id) });
t.check("a teammate can't remove my calendar", msg(x.html).includes('no longer connected') && (await sql`select 1 from calendar_sources where id = ${zoho.id}`).length === 1, msg(x.html));
x = await ada.s.submit('/team/calendar/subscribe', r.html, 'name="url"', { op: 'refresh', sourceId: String(zoho.id) });
t.check("…or update it", msg(x.html).includes('no longer connected'), msg(x.html));

// At most 5.
const addForm = (await me.get('/team/calendar/subscribe')).html;
const fillers = await sql`insert into calendar_sources (user_id, url_enc, host, name) select ${mine.id}, 'v1:x', 'calendar.google.com', 'Filler ' || g from generate_series(1, 3) g returning id`;
r = await me.get('/team/calendar/subscribe');
t.check('with 5 connected the add form is gone and the page says why', !r.html.includes('name="url"') && un(r.html).includes('the most Hub takes'));
x = await me.submit('/team/calendar/subscribe', addForm, 'name="url"', { op: 'add', name: 'Sixth', url: `${fake}/ics/${cal2}` });
t.check('a sixth is refused', (await sql`select count(*)::int as n from calendar_sources where user_id = ${mine.id}`)[0].n === 5);
await sql`delete from calendar_sources where id in ${sql(fillers.map((f) => f.id))}`;

// A paused person's calendar isn't shown.
const ghost = await newStaff('Ghost');
await sql`insert into calendar_busy (user_id, day, start_time, end_time, title) values (${ghost.id}, ${today}, '12:00', '13:00', 'Ghost thing')`;
r = await ada.s.get(`/team/calendar?month=${month(today)}`);
t.check('an active teammate with rows shows', un(r.html).includes(`${ghost.name} busy 12:00–13:00`));
await sql`update users set active = false where id = ${ghost.id}`;
r = await ada.s.get(`/team/calendar?month=${month(today)}`);
t.check("a paused person's busy times are hidden", !un(r.html).includes(`${ghost.name} busy`));

// ---- my Hub feed doesn't echo my own calendar back
r = await me.get('/team/calendar/subscribe');
x = await me.submit('/team/calendar/subscribe', r.html, 'Make', { op: 'new' });
const feed = x.html.match(/value="(http[^"]*\/api\/calendar\/[\w-]+)"/)?.[1];
const feedText = feed ? await (await fetch(base + feed.replace(/^https?:\/\/[^/]+/, ''))).text() : '';
t.check('my Hub feed has none of my own calendar in it', !!feed && feedText.startsWith('BEGIN:VCALENDAR') && !feedText.includes(`Dentist ${tag}`));

// ---- refreshing
r = await me.get('/team/calendar/subscribe');
const text = un(r.html).replace(/<[^>]+>/g, '');
t.check('the page lists each calendar, with when and how many', text.includes('Zoho · 127.0.0.1') && text.includes('Google · 127.0.0.1') && /Last updated just now \(\d+ entries\)/.test(text) && text.includes('Last updated just now (1 entry)'), text.match(/Zoho ·[^)]*\)/)?.[0]);
const zohoForm = `name="sourceId" value="${zoho.id}"`;
x = await me.submit('/team/calendar/subscribe', r.html, zohoForm, { op: 'refresh' });
t.check('"Update now" straight after reading is refused', msg(x.html).includes('less than a minute ago'), msg(x.html));

await put(calName, ics(['BEGIN:VEVENT', `UID:new-${tag}`, `DTSTART:${z(today, '19:00')}`, `DTEND:${z(today, '20:00')}`, `SUMMARY:New meeting ${tag}`, 'END:VEVENT'].join('\r\n')));
let c = await cron();
t.check('the uptime cron leaves a calendar read under 15 minutes ago alone', c.ok && !(await sql`select 1 from calendar_busy where user_id = ${mine.id} and title = ${`New meeting ${tag}`}`).length, JSON.stringify(c));
await sql`update calendar_sources set checked_at = now() - interval '20 minutes' where user_id = ${mine.id}`;
c = await cron();
t.check('after 15 minutes the uptime cron reads it again', c.ok && c.calendars?.synced >= 1
  && (await sql`select 1 from calendar_busy where user_id = ${mine.id} and title = ${`New meeting ${tag}`}`).length === 1, JSON.stringify(c));

await sql`update calendar_sources set checked_at = now() - interval '2 minutes' where id = ${zoho.id}`;
r = await me.get('/team/calendar/subscribe');
x = await me.submit('/team/calendar/subscribe', r.html, zohoForm, { op: 'refresh' });
t.check('"Update now" works after a minute', msg(x.html).startsWith('Updated:'), msg(x.html));

// The calendar disappears: Hub keeps what it had and says so.
const before = (await sql`select count(*)::int as n from calendar_busy where source_id = ${zoho.id}`)[0].n;
await fetch(`${fake}/ics/${calName}`, { method: 'DELETE' });
await sql`update calendar_sources set checked_at = now() - interval '20 minutes' where user_id = ${mine.id}`;
c = await cron();
const [after] = await sql`select error, (select count(*)::int from calendar_busy where source_id = ${zoho.id}) as n from calendar_sources where id = ${zoho.id}`;
t.check('a failed read keeps the entries and records why', c.ok && c.calendars?.failed >= 1 && after.n === before && after.error?.includes("doesn't exist"), JSON.stringify({ c, after }));
t.check('the other calendar is unaffected', (await sql`select error from calendar_sources where id = ${google.id}`)[0].error === null);
r = await me.get('/team/calendar');
t.check('the calendar page warns the owner, with a link to fix it', un(r.html).includes("Hub couldn't read your Zoho calendar lately") && !un(r.html).includes('your Google calendar lately') && r.html.includes('href="/team/calendar/subscribe#own"'));
r = await ada.s.get('/team/calendar');
t.check("teammates don't see the warning", !un(r.html).includes("couldn't read your"));

// ---- removing
r = await me.get('/team/calendar/subscribe');
x = await me.submit('/team/calendar/subscribe', r.html, zohoForm, { op: 'remove' });
t.check('removing one deletes its link and everything read from it', x.loc?.includes('did=removed') && un((await me.get('/team/calendar/subscribe?did=removed')).html).includes('no longer shown in Hub')
  && (await sql`select 1 from calendar_sources where id = ${zoho.id}`).length === 0
  && (await sql`select 1 from calendar_busy where source_id = ${zoho.id}`).length === 0, msg(x.html));
t.check('…and keeps the other', (await sql`select 1 from calendar_busy where source_id = ${google.id}`).length === 1);
r = await ada.s.get(`/team/calendar?month=${month(today)}`);
t.check('teammates now only see the other one', un(r.html).includes(`${mine.name} busy 11:00–12:00`), un(r.html).match(new RegExp(`${mine.name} busy[^<"]*`))?.[0]);
r = await me.get('/team/calendar/subscribe');
x = await me.submit('/team/calendar/subscribe', r.html, `name="sourceId" value="${google.id}"`, { op: 'remove' });
t.check('removing the last one leaves nothing', (await sql`select 1 from calendar_sources where user_id = ${mine.id}`).length === 0
  && (await sql`select 1 from calendar_busy where user_id = ${mine.id}`).length === 0, msg(x.html));
r = await ada.s.get(`/team/calendar?month=${month(today)}`);
t.check("teammates no longer see me busy", !un(r.html).includes(`${mine.name} busy`));

await sql.end();
t.done();
