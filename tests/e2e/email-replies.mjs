// Clients reply to request emails: Resend's webhook (signed) → Hub fetches the email → reply added to the request.
// The runner plays Resend's API on the fake website. Usage: node email-replies.mjs <base url> <admin set-password token>
import { createHmac, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { clientIds, inviteClient, makeChecker, openRequest, signInStaff } from './_helpers.mjs';
const [base, token] = process.argv.slice(2);
const { E2E_SESSION_SECRET: sessionSecret, E2E_WEBHOOK_SECRET: hookSecret, E2E_INBOUND_DOMAIN: domain, E2E_FAKE_SITE: fake, E2E_DATABASE_URL } = process.env;
const t = makeChecker();
const tag = Date.now().toString(36);
const sql = postgres(E2E_DATABASE_URL, { max: 1, prepare: false });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const replyTo = (rid, uid, sig) => `reply+${rid}-${uid}-${sig ?? createHmac('sha256', `hub-reply\n${sessionSecret}`).update(`${rid}.${uid}`).digest('hex').slice(0, 24)}@${domain}`;
const sign = (id, ts, body) => `v1,${createHmac('sha256', Buffer.from(hookSecret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${ts}.${body}`).digest('base64')}`;
async function hook(event, { id = `msg_${randomBytes(6).toString('hex')}`, ts = Math.floor(Date.now() / 1000), signature } = {}) {
  const body = JSON.stringify(event);
  const res = await fetch(`${base}/api/inbound-email`, {
    method: 'POST', body,
    headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': String(ts), 'svix-signature': signature ?? sign(id, ts, body) },
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
/** An email arriving: stored on the fake Resend, then announced by the webhook. */
async function arrive({ from, to, subject = 'Re: [BeamX Hub] New reply', text = null, html = null, headers = {}, attachments = [], files = {}, store = true, emailId }) {
  const id = emailId ?? `em_${randomBytes(8).toString('hex')}`;
  if (store) await fetch(`${fake}/resend/put`, { method: 'POST', body: JSON.stringify({ id, files, email: { from, to: [to], subject, text, html, headers, attachments, created_at: new Date().toISOString() } }) });
  const r = await hook({ type: 'email.received', created_at: new Date().toISOString(), data: { email_id: id, from, to: [to], cc: [], bcc: [], received_for: [to], subject, message_id: `<${id}@mail>`, created_at: new Date().toISOString(), attachments: [] } });
  return { ...r, id };
}

const staff = await signInStaff(base, token);
const [c1, c2] = await clientIds(staff);
const a = await inviteClient(base, staff, c1, 'mail-a');
const b = await inviteClient(base, staff, c1, 'mail-b');      // a colleague at the same client
const z = await inviteClient(base, staff, c2, 'mail-z');      // someone at another client
const uid = async (email) => (await sql`select id from users where lower(email) = ${email.toLowerCase()}`)[0].id;
const [ua, ub, uz] = [await uid(a.email), await uid(b.email), await uid(z.email)];
const rid = await openRequest(a.s, `Email reply test ${tag}`);
const thread = async () => (await staff.get(`/team/requests/${rid}`)).html;

// The team replies and marks it waiting on the client.
let r = await staff.get(`/team/requests/${rid}`);
await staff.submit(`/team/requests/${rid}`, r.html, 'name="internal"', { body: 'Which page is it?', internal: '', status: 'awaiting_client' });

// ---- the webhook only accepts Resend's signature
let res = await hook({ type: 'email.received', data: { email_id: 'x' } }, { signature: 'v1,bm9wZQ==' });
t.check('a bad signature is refused', res.status === 401, String(res.status));
res = await hook({ type: 'email.received', data: { email_id: 'x' } }, { ts: Math.floor(Date.now() / 1000) - 3600 });
t.check('an old signature is refused', res.status === 401, String(res.status));
res = await fetch(`${base}/api/inbound-email`, { method: 'POST', body: '{}' }).then((x) => x.status);
t.check('an unsigned call is refused', res === 401, String(res));
res = await hook({ type: 'email.delivered', data: { email_id: 'x' } });
t.check('other events are acknowledged and ignored', res.status === 200 && res.json.ignored === 'email.delivered', JSON.stringify(res.json));

// ---- a genuine reply, with Gmail-style quoting and a screenshot
const marker = '##- Please type your reply above this line -##';
const quoted = `Thanks, it's the contact page ${tag}.\nIt shows a 500 error.\n\nOn Tue, 2 Dec 2026 at 10:00, Hub <hub@beamx.test>\nwrote:\n> ${marker}\n> Which page is it?\n`;
let x = await arrive({ from: `Mail A <${a.email.toUpperCase()}>`, to: replyTo(rid, ua), text: quoted,
  attachments: [{ id: 'att1', filename: 'screen.png', size: PNG.length, content_type: 'image/png', content_disposition: 'attachment', content_id: null },
                { id: 'att2', filename: 'evil.svg', size: 10, content_type: 'image/svg+xml', content_disposition: 'attachment', content_id: null }],
  files: { att1: PNG.toString('base64'), att2: Buffer.from('<svg/>').toString('base64') } });
t.check('a genuine reply is added', x.status === 200 && x.json.status === 'added', JSON.stringify(x.json));
let h = await thread();
t.check('the new text is in the thread', h.includes(`it&#x27;s the contact page ${tag}.`) || h.includes(`it's the contact page ${tag}.`));
t.check('the quoted email is cut off', !h.includes('Hub &lt;hub@beamx.test&gt;') && !h.includes('hub@beamx.test'));
t.check('marked "By email"', h.includes('By email'));
t.check('the screenshot is attached', h.includes('screen.png'));
t.check('a file type Hub refuses is listed as not attached', h.includes('Not attached: evil.svg'));
t.check('the reply hands the request back to the team', (await sql`select status from requests where id = ${Number(rid)}`)[0].status === 'in_progress');

x = await arrive({ from: a.email, to: replyTo(rid, ua), text: 'dup', emailId: x.id, store: false });
t.check('the same email twice is added once', x.json.status === 'duplicate', JSON.stringify(x.json));

// ---- refused or ignored
x = await arrive({ from: a.email, to: replyTo(rid, ua, '0'.repeat(24)), text: `Forged ${tag}` });
t.check('a changed reply address is ignored', x.json.status === 'ignored', JSON.stringify(x.json));
x = await arrive({ from: a.email, to: replyTo(Number(rid), uz), text: `Wrong person ${tag}` });
t.check('an address made for someone at another client is refused', x.json.status === 'rejected', JSON.stringify(x.json));
x = await arrive({ from: `stranger-${tag}@example.test`, to: replyTo(rid, ua), text: `Stranger ${tag}` });
t.check('a sender who is not a Hub user at the client is refused', x.json.status === 'rejected', JSON.stringify(x.json));
x = await arrive({ from: z.email, to: replyTo(rid, ua), text: `Other client ${tag}` });
t.check('a Hub user at another client is refused', x.json.status === 'rejected', JSON.stringify(x.json));
x = await arrive({ from: a.email, to: replyTo(rid, ua), subject: 'Automatic reply: away', text: `Out of office ${tag}`, headers: { 'Auto-Submitted': 'auto-replied' } });
t.check('an out-of-office reply is ignored', x.json.status === 'ignored', JSON.stringify(x.json));
x = await arrive({ from: a.email, to: replyTo(rid, ua), text: `\n${marker}\nWhich page is it?` });
t.check('a reply with nothing above the quote is ignored', x.json.status === 'ignored', JSON.stringify(x.json));
x = await arrive({ from: a.email, to: `hello@${domain}`, text: `Not a reply ${tag}` });
t.check('mail to another address at the domain is ignored', x.json.status === 'ignored', JSON.stringify(x.json));
h = await thread();
t.check('none of those reached the thread', ['Forged', 'Wrong person', 'Stranger', 'Other client', 'Out of office', 'Not a reply'].every((w) => !h.includes(`${w} ${tag}`)));
r = await staff.get('/team/errors');
t.check('a reply from an unknown sender shows up for admins', r.html.includes('was not added'));

// ---- a colleague copied in replies from their own address: added as them
x = await arrive({ from: b.email, to: replyTo(rid, ua), html: `<div dir="ltr">Colleague here ${tag} &amp; more</div><div class="gmail_quote"><div>${marker}</div><blockquote>old</blockquote></div>` });
t.check('a colleague at the same client can reply', x.json.status === 'added', JSON.stringify(x.json));
h = await thread();
t.check('an HTML-only email is read, quote cut', h.includes(`Colleague here ${tag} &amp; more`) && !h.includes('>old<'));
t.check('the reply is under the colleague\'s name', h.includes('mail-b'));

// ---- Resend unavailable: the webhook fails so Resend retries, and the retry works
x = await arrive({ from: a.email, to: replyTo(rid, ua), text: `Retry me ${tag}`, store: false });
t.check('if the email cannot be fetched, the webhook asks Resend to retry', x.status === 500, String(x.status));
const retryId = x.id;
await fetch(`${fake}/resend/put`, { method: 'POST', body: JSON.stringify({ id: retryId, email: { from: a.email, to: [replyTo(rid, ua)], subject: 'Re', text: `Retry me ${tag}`, html: null, headers: {}, attachments: [] } }) });
x = await arrive({ from: a.email, to: replyTo(rid, ua), emailId: retryId, store: false });
t.check('the retry is added', x.json.status === 'added', JSON.stringify(x.json));

// ---- a paused person can't reply by email
await sql`update users set active = false where id = ${ub}`;
x = await arrive({ from: b.email, to: replyTo(rid, ub), text: `Paused ${tag}` });
t.check('a paused person is refused', x.json.status === 'rejected', JSON.stringify(x.json));
await sql`update users set active = true where id = ${ub}`;

// ---- still works from the portal, and the admin page shows what arrived
r = await a.s.get(`/portal/requests/${rid}`);
t.check('the portal mentions replying by email', r.html.includes('You can also reply to our emails'));
await a.s.submit(`/portal/requests/${rid}`, r.html, 'name="requestId"', { body: `Typed in Hub ${tag}` });
h = await thread();
t.check('replies typed in the portal still work', h.includes(`Typed in Hub ${tag}`));
r = await staff.get('/team/settings');
t.check('Admin → Settings shows email replies are on', r.html.includes('Email replies') && r.html.includes('>On<'));
t.check('and lists what arrived', r.html.includes('Not added') && r.html.includes('Added'));

const [{ n }] = await sql`select count(*)::int as n from request_comments where request_id = ${Number(rid)} and via_email`;
t.check('exactly three replies came in by email', n === 3, String(n));
await sql.end();
t.done();
