// One search box across the team side.
// Usage: node search.mjs <base url> <set-password token for a new admin>
import { clientIds, inviteClient, makeChecker, openRequest, signInStaff, teamWrite } from './_helpers.mjs';
const [base, token] = process.argv.slice(2);
const t = makeChecker();
const tag = Date.now().toString(36);
const q = (s) => `/team/search?q=${encodeURIComponent(s)}`;

const staff = await signInStaff(base, token);
const [c1] = await clientIds(staff);
const { s: client, email } = await inviteClient(base, staff, c1, 'search-a');
const rid = await openRequest(client, `Blue widget ${tag}`, `The zebra${tag} page is broken`);
await teamWrite(staff, rid, `Looked at it: kiwi${tag} cache`, true);

let r = await staff.get('/team');
t.check('the sidebar has a search box', r.html.includes('action="/team/search"') && r.html.includes('name="q"'));

r = await staff.get('/team/search');
t.check('search page loads empty', r.status === 200 && r.html.includes('Search everything'));

r = await staff.get(q(`widget ${tag}`));
t.check('finds a request by its title', r.html.includes('id="requests"') && r.html.includes(`Blue widget ${tag}`));
r = await staff.get(q(`zebra${tag}`));
t.check('finds a request by its text, with a snippet', r.html.includes(`Blue widget ${tag}`) && r.html.includes(`The zebra${tag} page`));
r = await staff.get(q(`kiwi${tag}`));
t.check('finds a request by an internal note, and says so', r.html.includes(`Blue widget ${tag}`) && r.html.includes('Internal note:'));
r = await staff.get(q(`#${rid}`));
t.check('"#id" finds that request', r.html.includes(`href="/team/requests/${rid}"`));

r = await staff.get(q('Acme'));
t.check('finds a client by name', r.html.includes('id="clients"') && r.html.includes(`href="/team/clients/${c1}"`));
r = await staff.get(q('Website'));
t.check('finds projects by name', r.html.includes('id="projects"') && r.html.includes('Acme Bakery'));
r = await staff.get(q(email));
t.check('finds a person by email, linked to their client', r.html.includes('id="people"') && r.html.includes(email));

r = await staff.get(q('a'));
t.check('one letter asks for more', r.html.includes('at least two letters'));
r = await staff.get(q('%_\\'));
t.check('wildcard characters are searched literally', r.status === 200 && r.html.includes('Nothing matches'), String(r.status));
r = await staff.get(q(`nothing-like-this-${tag}`));
t.check('no matches says so', r.html.includes('Nothing matches'));

r = await client.get(q('Acme'));
t.check('clients cannot use team search', r.status >= 300 && r.status < 400, String(r.status));

t.done();
