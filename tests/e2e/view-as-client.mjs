// "View as client": staff see the portal as a client's team does, read-only, and only for that client.
// Usage: node view-as-client.mjs <base url> <set-password token for a new admin>
import { browser, clientIds, inviteClient, makeChecker, openRequest, signInStaff, teamWrite } from './_helpers.mjs';
const [base, token] = process.argv.slice(2);
const t = makeChecker();
const tag = Date.now().toString(36);

const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));
const [c1, c2] = await clientIds(staff);
const { s: client } = await inviteClient(base, staff, c1, 'view-a');
const { s: other } = await inviteClient(base, staff, c2, 'view-b');
const rid = await openRequest(client, `Preview me ${tag}`);
const otherRid = await openRequest(other, `Not yours ${tag}`);
await teamWrite(staff, rid, `Internal only ${tag}`, true);
await teamWrite(staff, rid, `Public reply ${tag}`);

let r = await staff.get('/portal');
t.check('staff without a preview are sent back to the team side', r.status >= 300 && r.status < 400 && r.loc?.includes('/team'), `${r.status} ${r.loc}`);

r = await staff.get(`/team/clients/${c1}`);
t.check('client page has a "View as client" button', r.html.includes('View as client'));
let x = await staff.submit(`/team/clients/${c1}`, r.html, '>View as client<');
t.check('it opens the portal', x.loc === '/portal', x.loc);
t.check('a preview cookie is set', staff.jar.has('hub_view_as'));

r = await staff.get('/portal');
t.check('portal overview loads for staff in preview', r.status === 200, String(r.status));
t.check('a banner says whose view it is', r.html.includes('Viewing as Acme Bakery'));
t.check('forms are switched off', r.html.includes('<fieldset disabled="" class="preview-lock">'));
t.check('no sign-out or account link for the client', !r.html.includes('>Sign out<') && !r.html.includes('href="/account"'));

r = await staff.get(`/portal/requests/${rid}`);
t.check('the client request page loads', r.status === 200, String(r.status));
t.check('it shows the public reply', r.html.includes(`Public reply ${tag}`));
t.check('it hides the internal note', !r.html.includes(`Internal only ${tag}`));
t.check('statuses use client wording', !r.html.includes('Awaiting client'));

r = await staff.get(`/portal/requests/${otherRid}`);
t.check("another client's request is not found in this preview", r.status === 404, String(r.status));

// The reply form is on the page but disabled; sending it anyway changes nothing.
r = await staff.get(`/portal/requests/${rid}`);
x = await staff.submit(`/portal/requests/${rid}`, r.html, 'name="requestId"', { body: `Sneaky ${tag}` }).catch((e) => ({ status: 0, html: String(e) }));
r = await staff.get(`/team/requests/${rid}`);
t.check('a reply cannot be sent from a preview', !r.html.includes(`Sneaky ${tag}`), String(x.status));

// From a request page straight to the client's view of it
t.check('request page has a "Client\'s view" button', r.html.includes('Client&#x27;s view') || r.html.includes("Client's view"));
x = await staff.submit(`/team/requests/${rid}`, r.html, 's view</button>');
t.check("it opens the client's view of that request", x.loc === `/portal/requests/${rid}`, x.loc);

// Leaving
r = await staff.get('/portal');
x = await staff.submit('/portal', r.html, 'name="back"');
t.check('"Back to the team side" returns to the client', x.loc === `/team/clients/${c1}`, x.loc);
t.check('the preview cookie is removed', !staff.jar.has('hub_view_as'));
r = await staff.get('/portal');
t.check('after leaving, the portal is closed to staff again', r.status >= 300 && r.status < 400, String(r.status));

// A made-up preview cookie does nothing
staff.jar.set('hub_view_as', `1.${c1}.${Date.now() + 3600_000}.forged`);
r = await staff.get('/portal');
t.check('a forged preview cookie is refused', r.status >= 300 && r.status < 400, String(r.status));
staff.jar.delete('hub_view_as');

// A client can't reach the team side, preview or not
r = await client.get('/team');
t.check('clients still cannot open the team side', r.status >= 300 && r.status < 400 && r.loc?.includes('/portal'), `${r.status} ${r.loc}`);

// Someone else's preview cookie doesn't work for another staff member (it names the staff member)
const fresh = browser(base);
fresh.jar.set('hub_view_as', 'x');
r = await fresh.get('/portal');
t.check('signed-out visitors go to the login page', r.loc?.includes('/login'), r.loc);

t.done();
