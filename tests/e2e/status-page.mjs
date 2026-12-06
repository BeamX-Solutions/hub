// Status pages: the client's portal Status page and the optional public /status/<token> page, against the runner's
// fake site. Usage: node status-page.mjs <base url> <set-password token for a new admin>
import { browser, clientIds, inviteClient, makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const SITE = process.env.E2E_FAKE_SITE ?? 'http://127.0.0.1:3299';
const t = makeChecker();
const { check } = t;
const tag = Date.now().toString(36);
const setSite = (mode) => fetch(`${SITE}/set?mode=${mode}`).then((r) => r.text());

await setSite('up');
const staff = await signInStaff(base, token);
check('staff signed in', staff.jar.has('hub_session'));
const [c1, c2] = await clientIds(staff);
const { s: client } = await inviteClient(base, staff, c1, 'st-a');
const { s: other } = await inviteClient(base, staff, c2, 'st-b');

// sites: one the client sees, one team-only
const addSite = async (name, visible) => {
  const r = await staff.get('/team/uptime/new');
  const x = await staff.submit('/team/uptime/new', r.html, 'name="url"', { clientId: c1, projectId: '', name, url: `${SITE}/site`, keyword: '', ...(visible ? { visibleToClient: 'on' } : {}) });
  return x.loc.replace(/\?.*/, '');
};
const name = `Shop ${tag}`;
const mp = await addSite(name, true);
await addSite(`Secret ${tag}`, false);
const checkNow = async () => { const r = await staff.get(mp); return staff.submit(mp, r.html, 'value="check"', {}); };

let r = await client.get('/portal/status');
check('portal Status page opens', r.status === 200 && r.html.includes('Checking your sites'), String(r.status));
check('portal nav links to Status', r.html.includes('href="/portal/status"'));

// up, then an outage, then back up
await checkNow();
await setSite('down');
await checkNow();
let x = await checkNow();
check('site went down', msg(x.html).startsWith('Down:'), msg(x.html));
r = await client.get('/portal/status');
check('status banner says there is a problem', r.html.includes('status-banner--bad') && r.html.includes(`${name} is having problems`));
check('the outage shows as ongoing', r.html.includes('Recent problems') && r.html.includes('Ongoing'));
await setSite('up');
x = await checkNow();
check('site came back up', msg(x.html).startsWith('Back up'), msg(x.html));

r = await client.get('/portal/status');
check('all online now', r.html.includes('status-banner--ok') && r.html.includes('Online'));
check('90 daily bars for the site', (r.html.match(/<div class="uptime-bars"[\s\S]*?<\/div>/)?.[0].match(/<span/g) ?? []).length === 90);
check("today's bar shows the problem", /class="is-minor" title="[^"]*down for/.test(r.html));
check('the closed outage is listed with its length', r.html.includes('Down for'));
check('portal shows the address', r.html.includes('127.0.0.1:3299/site'));
check("team-only site and error details aren't shown", !r.html.includes(`Secret ${tag}`) && !r.html.includes('HTTP 503'));
check("another client doesn't see it", !(await other.get('/portal/status')).html.includes(name));
r = await client.get('/portal');
check('overview links to the Status page', r.html.includes('Status page'));

// the public page: off until turned on
check('client admin sees the switch, off', r.status === 200 && (await client.get('/portal/status')).html.includes('Turn on public page'));
r = await client.get('/portal/status');
x = await client.submit('/portal/status', r.html, 'Turn on public page', { op: 'on' });
check('client admin turns the public page on', msg(x.html).includes('is on'), msg(x.html));
r = await client.get('/portal/status');
const linkIn = (html) => html.match(new RegExp(`${base}/status/([\\w-]{16,})`))?.[1];
const link1 = linkIn(r.html);
check('the link is shown', !!link1);

const anon = browser(base);
r = await anon.get(`/status/${link1}`);
check('public page opens without signing in', r.status === 200 && r.html.includes(' status</h1>'), String(r.status));
check('public page lists the site', r.html.includes(name) && r.html.includes('uptime-bars'));
check('public page hides the address, errors and team-only sites', !r.html.includes('127.0.0.1:3299') && !r.html.includes('HTTP 503') && !r.html.includes(`Secret ${tag}`));
check('public page has no portal navigation', !r.html.includes('href="/portal'));
check('public page is not indexed', r.html.includes('noindex'));
r = await anon.get('/status/not-a-real-token-at-all');
check('a wrong link is not found', r.status === 404, String(r.status));

// staff see and control the same link
r = await staff.get(`/team/clients/${c1}`);
check("client page shows the public link", r.html.includes('Public status page') && r.html.includes(`/status/${link1}`));
x = await staff.submit(`/team/clients/${c1}`, r.html, 'New link', { op: 'on' });
check('staff make a new link', msg(x.html).includes('is on'), msg(x.html));
r = await staff.get(`/team/clients/${c1}`);
const link2 = linkIn(r.html);
check('the link changed', !!link2 && link2 !== link1);
check('the old link stops working', (await anon.get(`/status/${link1}`)).status === 404);
check('the new link works', (await anon.get(`/status/${link2}`)).status === 200);
check('client admin sees the new link too', (await client.get('/portal/status')).html.includes(`/status/${link2}`));

r = await staff.get(`/team/clients/${c1}`);
x = await staff.submit(`/team/clients/${c1}`, r.html, 'Turn off', { op: 'off' });
check('staff turn it off', msg(x.html).includes('is off'), msg(x.html));
check('the link stops working', (await anon.get(`/status/${link2}`)).status === 404);
check('the portal shows it off again', (await client.get('/portal/status')).html.includes('Turn on public page'));

// pause: the site disappears from both pages
r = await staff.get(mp);
await staff.submit(mp, r.html, 'value="pause"', {});
r = await client.get('/portal/status');
check('a paused site is not shown', !r.html.includes(name));

t.done();
