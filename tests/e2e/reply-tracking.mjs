// Requests waiting on the team: flagged until someone at BeamX writes back, and in red after "reply within" hours.
// Usage: node reply-tracking.mjs <base url> <set-password token for a new admin>
import postgres from 'postgres';
import { clientIds, inviteClient, makeChecker, msg, openRequest, signInStaff, teamWrite } from './_helpers.mjs';
const [base, token] = process.argv.slice(2);
const t = makeChecker();
const tag = Date.now().toString(36);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });

const staff = await signInStaff(base, token);
const [c1] = await clientIds(staff);
const { s: client } = await inviteClient(base, staff, c1, 'wait-a');
const title = `Waiting test ${tag}`;
const rid = await openRequest(client, title);
const inWaiting = async () => (await staff.get('/team/requests?view=waiting')).html;
const rowFor = (html) => html.split('<li').find((l) => l.includes(title)) ?? '';

let h = await inWaiting();
t.check('a new client request is waiting on us', h.includes(title));
t.check('labelled "No reply"', rowFor(h).includes('No reply'));
let r = await staff.get('/team');
t.check('dashboard counts it under "Waiting on us"', r.html.includes('Waiting on us'));
r = await staff.get(`/team/requests/${rid}`);
t.check('the request page says it is waiting', r.html.includes('has waited') && r.html.includes('for a reply from BeamX'));

await teamWrite(staff, rid, 'Internal: checking', true);
t.check('an internal note does not count as a reply', (await inWaiting()).includes(title));

await teamWrite(staff, rid, 'On it, will update you today.');
t.check('a reply to the client clears it', !(await inWaiting()).includes(title));
r = await staff.get(`/team/requests/${rid}`);
t.check('and the request page no longer says it is waiting', !r.html.includes('for a reply from BeamX'));

r = await client.get(`/portal/requests/${rid}`);
await client.submit(`/portal/requests/${rid}`, r.html, 'name="requestId"', { body: 'Any news?' });
h = await inWaiting();
t.check('a new client message puts it back', h.includes(title));
t.check('now labelled "Waiting"', rowFor(h).includes('>Waiting '));
t.check('not red yet', !rowFor(h).includes('badge--red'));

// Past the limit: set "reply within" to 1 hour and move the whole conversation 3 hours back.
r = await staff.get('/team/settings');
let x = await staff.submit('/team/settings', r.html, 'name="reply_within_hours"', { reply_within_hours: 'abc' });
t.check('a non-number is refused', msg(x.html).includes('number of hours'), msg(x.html));
x = await staff.submit('/team/settings', r.html, 'name="reply_within_hours"', { reply_within_hours: '1', time_tracking: '' });
t.check('"reply within" saves', msg(x.html) === 'Settings saved.', msg(x.html));
await sql`update request_comments set created_at = created_at - interval '3 hours' where request_id = ${Number(rid)}`;
await sql`update requests set created_at = created_at - interval '3 hours' where id = ${Number(rid)}`;
h = await inWaiting();
t.check('past the limit it turns red', rowFor(h).includes('badge--red'));
r = await staff.get('/team/requests');
t.check('the requests list warns about it', r.html.includes('waited more than 1 hour for a reply'));
r = await staff.get('/team');
t.check('the dashboard lists it', r.html.includes('Waiting more than 1 hour for a reply') && r.html.includes(title));

// Closed requests and requests awaiting the client are never waiting.
r = await staff.get(`/team/requests/${rid}`);
await staff.submit(`/team/requests/${rid}`, r.html, 'aria-label="Set status"', { status: 'done' });
t.check('a closed request is not waiting', !(await inWaiting()).includes(title));

r = await staff.get('/team/requests');
t.check('the requests page shows the average first reply', /first reply in [\d ]+(min|h|d)/.test(r.html), r.html.match(/Last 30 days[^<]*/)?.[0]);

r = await staff.get('/team/settings');
await staff.submit('/team/settings', r.html, 'name="reply_within_hours"', { reply_within_hours: '24', time_tracking: '' });
await sql.end();
t.done();
