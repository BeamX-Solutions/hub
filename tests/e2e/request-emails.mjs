// Staff logging a request for a client: Hub says who was emailed, and warns when nobody at the client can get emails
// (no one in the portal yet), instead of sending nothing in silence.
// Usage: node request-emails.mjs <base url> <set-password token for a new admin>
import postgres from 'postgres';
import { emailLog, inviteClient, makeChecker, msg, signInStaff, teamWrite } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));
const [client] = await sql`insert into clients (name) values (${`Quiet Ltd ${tag}`}) returning id, name`;

const logRequest = async (title) => {
  const r = await staff.get(`/team/requests/new?client=${client.id}`);
  return staff.submit(`/team/requests/new?client=${client.id}`, r.html, 'name="clientId"', { title, body: 'Asked on the phone', priority: 'normal', notify: 'on' });
};

// No one in the portal: nobody is emailed, and the page says so.
let x = await logRequest(`Nobody to tell ${tag}`);
const rid = x.loc?.match(/\/team\/requests\/(\d+)/)?.[1];
t.check('request logged', !!rid, x.loc || msg(x.html));
t.check('the redirect says nobody was emailed', x.loc?.includes('emailed=0'), x.loc);
let r = await staff.get(x.loc);
t.check('the request page warns that nobody gets emails', r.html.includes('gets emails from Hub yet'));
t.check('and links to the client page to invite someone', r.html.includes(`href="/team/clients/${client.id}"`) && r.html.includes('Invite someone'));
t.check('no "we emailed" notice', !r.html.includes('Request logged. We emailed'));
x = await teamWrite(staff, rid, 'We are on it');
t.check('a reply says it was saved but not emailed', x.html.includes('Reply saved, but nobody was emailed'));

// An invited client who has set a password gets the emails, from the staff member's own address, with a copy to them.
const { email: clientEmail } = await inviteClient(base, staff, client.id, 'quiet-a');
const [me] = await sql`select name from users where email = ${adminEmail}`;
let at = (await emailLog()).at;
x = await logRequest(`Someone to tell ${tag}`);
let mail = (await emailLog(at)).lines.find((l) => l.includes(`We've logged your request: Someone to tell ${tag}`));
t.check('the email goes to the client', mail?.includes(`to=${clientEmail}`), mail);
t.check('it comes from the staff member (same domain as Hub)', mail?.includes(`from="${me.name} at BeamX Solutions" <${adminEmail}>`), mail);
t.check('they get a copy', mail?.includes(`bcc=${adminEmail}`), mail);
t.check('the redirect says one person was emailed', x.loc?.includes('emailed=1'), x.loc);
r = await staff.get(x.loc);
t.check('the page says who was emailed', r.html.includes('We emailed the 1 person at'));
t.check('the warning is gone', !r.html.includes('gets emails from Hub yet'));
const rid2 = x.loc.match(/\/team\/requests\/(\d+)/)[1];
at = (await emailLog()).at;
x = await teamWrite(staff, rid2, 'Done now');
t.check('a reply says it was sent', msg(x.html) === 'Reply sent to the client.', msg(x.html));
mail = (await emailLog(at)).lines.find((l) => l.includes(`New reply on: Someone to tell ${tag}`));
t.check('the reply comes from them too, with a copy', mail?.includes(`<${adminEmail}>`) && mail.includes(`bcc=${adminEmail}`), mail);
t.check("client replies still go to Hub's reply address", /reply-to=reply\+[^ ]+@reply\.hub\.example\.test/.test(mail ?? ''), mail);

// A bare status change comes from them without a copy.
r = await staff.get(`/team/requests/${rid2}`);
at = (await emailLog()).at;
await staff.submit(`/team/requests/${rid2}`, r.html, 'class="pill-btn"', { status: 'done' });
mail = (await emailLog(at)).lines.find((l) => l.includes(`Someone to tell ${tag}: `));
t.check('a status email comes from them without a copy', mail?.includes(`<${adminEmail}>`) && !mail.includes('bcc='), mail);

// Without the email switch nothing is claimed.
r = await staff.get(`/team/requests/new?client=${client.id}`);
x = await staff.submit(`/team/requests/new?client=${client.id}`, r.html, 'name="clientId"', { title: `No email ${tag}`, body: '', priority: 'normal', notify: '' });
t.check('switch off: no emailed count', x.loc && !x.loc.includes('emailed='), x.loc);

await sql.end();
t.done();
