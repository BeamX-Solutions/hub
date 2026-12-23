// Client logos, the client edit page and deleting a client.
// Usage: node clients.mjs <base url> <set-password token for a new admin>
// The clients made here are named "Zz…" and end up deleted or archived, so other tests' "first two clients" don't change.
import { browser, inviteClient, makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const t = makeChecker();
const { check } = t;
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

// A 1×1 PNG, a JPG header and a text file pretending to be a PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
const file = (bytes, name, type) => new File([bytes], name, { type });
const fields = (name, extra = {}) => ({ name, contact_name: 'Ada', contact_email: `ada-${tag}@example.test`, phone: '0800 000 0000', website: 'example.com', notes: `secret-note-${tag}`, ...extra });

const staff = await signInStaff(base, token);
check('staff signed in', staff.jar.has('hub_session'));

// ---- add a client with a logo
const name = `Zz Logo ${tag}`;
let r = await staff.get('/team/clients/new');
check('new client form has a logo field', r.html.includes('name="logo"') && r.html.includes('type="file"'));
let x = await staff.submit('/team/clients/new', r.html, 'name="logo"', fields(name, { logo: file(PNG, 'logo.png', 'image/png') }));
const page = x.loc;
const cid = page.match(/\/team\/clients\/(\d+)$/)?.[1];
check('client added → its page', !!cid, x.loc);

r = await staff.get(page);
check('client page shows the logo inline, as a small thumbnail', r.html.includes('src="data:image/webp;base64,'));
const thumb = r.html.match(/data:image\/webp;base64,[\w+/=]+/)?.[0];
check('contact details are in the header', r.html.includes(`mailto:ada-${tag}@example.test`) && r.html.includes('>example.com<'));
check('the page has the three-column layout and full-width activity', r.html.includes('class="client-grid"') && r.html.includes('client-activity'));
check('internal notes show for the team', r.html.includes(`secret-note-${tag}`));
check('an Edit link goes to the edit page', r.html.includes(`href="/team/clients/${cid}/edit"`));
const logoUrl = `/logos/${cid}`;

let res = await fetch(base + logoUrl, { headers: { cookie: [...staff.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
const body = Buffer.from(await res.arrayBuffer());
check('staff can load the logo', res.status === 200 && res.headers.get('content-type') === 'image/png' && body.equals(PNG), String(res.status));
check('the logo is served safely', res.headers.get('x-content-type-options') === 'nosniff' && (res.headers.get('cache-control') ?? '').includes('private'));
check('signed-out visitors get nothing', (await fetch(base + logoUrl)).status === 404);

r = await staff.get('/team/clients');
check('clients list shows the logo inline', !!thumb && r.html.includes(thumb));
check('clients without a logo show initials', r.html.includes('client-logo--initials'));

// ---- who may see it
const { s: own } = await inviteClient(base, staff, cid, 'logo-own');
check("the client's own users can load it", (await own.get(`/logos/${cid}`)).status === 200);
const otherName = `Zz Other ${tag}`;
r = await staff.get('/team/clients/new');
x = await staff.submit('/team/clients/new', r.html, 'name="logo"', fields(otherName, { logo: file(JPG, 'other.jpg', 'image/jpeg') }));
const otherId = x.loc.match(/(\d+)$/)?.[1];
const { s: other } = await inviteClient(base, staff, otherId, 'logo-other');
check("another client's users can't", (await other.get(`/logos/${cid}`)).status === 404);
check('a JPG logo works too', (await other.get(`/logos/${otherId}`)).type === 'image/jpeg');

// ---- the edit page: bad files are refused, a new logo replaces the old one, it can be removed
const edit = `/team/clients/${cid}/edit`;
r = await staff.get(edit);
check('edit page opens with the details', r.status === 200 && r.html.includes(`value="${name}"`) && r.html.includes('Remove the logo'));
x = await staff.submit(edit, r.html, 'name="logo"', { ...fields(name), status: 'active', logo: file(Buffer.from('<svg onload=alert(1)>'), 'evil.png', 'image/png') });
check('a file that is not an image is refused', msg(x.html).includes('PNG, JPG or WebP'), msg(x.html));
x = await staff.submit(edit, r.html, 'name="logo"', { ...fields(name), status: 'active', logo: file(Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]), 'big.png', 'image/png') });
check('a logo over 1 MB is refused', msg(x.html).includes('over 1 MB'), msg(x.html));
x = await staff.submit(edit, r.html, 'name="logo"', { ...fields(name), status: 'active', logo: file(JPG, 'new.jpg', 'image/jpeg') });
check('a new logo saves', msg(x.html) === 'Saved.', msg(x.html));
r = await staff.get(page);
// The test JPG is only a header, so it can't be shrunk: the page falls back to linking the file.
check('the old thumbnail is gone and the new logo is linked instead', !r.html.includes(thumb) && r.html.includes(`src="/logos/${cid}?v=`));
check('the new logo is served', (await staff.get(`/logos/${cid}`)).type === 'image/jpeg');
r = await staff.get(edit);
x = await staff.submit(edit, r.html, 'name="logo"', { ...fields(name), status: 'active', removeLogo: 'on' });
r = await staff.get(page);
check('the logo can be removed', msg(x.html) === 'Saved.' && !r.html.includes(`/logos/${cid}?v=`) && !r.html.includes('data:image/webp') && (await staff.get(`/logos/${cid}`)).status === 404);

// ---- deleting: only archived clients, only with the name typed, never with sent invoices
r = await staff.get(edit);
check('delete is offered only after archiving', r.html.includes('archive it first') && !r.html.includes('Delete client</button>'));
x = await staff.submit(edit, r.html, 'name="logo"', { ...fields(name), status: 'archived', logo: file(PNG, 'logo.png', 'image/png') });
check('archive the client', msg(x.html).includes('archived'), msg(x.html));
check('their users are signed out', (await own.get('/portal')).status !== 200);

// a draft invoice goes with the client
r = await staff.get('/team/invoices/new');
x = await staff.submit('/team/invoices/new', r.html, 'name="desc_0"', { clientId: otherId, issuedOn: today, dueOn: today, terms: 'Due on Receipt', desc_0: 'Website care', qty_0: '1', rate_0: '1000' });
const draft = x.loc.replace(/\?.*/, '');
check('a draft invoice for the second client', /^\/team\/invoices\/\d+$/.test(draft), x.loc);

r = await staff.get(edit);
check('the delete form lists what goes', r.html.includes('Delete client</button>') && r.html.includes('1 portal user') && !/\d+ projects?\b/.test(r.html));
x = await staff.submit(edit, r.html, 'Delete client</button>', { confirm: 'wrong name' });
check('the wrong name is refused', msg(x.html).includes('Type the client'), msg(x.html));
check('so the client is still there', (await staff.get(page)).status === 200);
x = await staff.submit(edit, r.html, 'Delete client</button>', { confirm: name });
check('typing the name deletes it', x.loc.startsWith('/team/clients?deleted'), x.loc);
r = await staff.get('/team/clients?deleted=1');
check('the list says so and no longer has it', r.html.includes('Client deleted.') && !r.html.includes(name));
check('its page is gone', (await staff.get(page)).status === 404);
check('its logo is gone', (await staff.get(`/logos/${cid}`)).status === 404);
check("its user can't sign in", (await own.get('/portal')).status !== 200);
r = await staff.get('/team');
check('the deletion is in the team activity', r.html.includes(`${name} deleted from Hub`));

// the second client: archive, send an invoice → can't be deleted
const edit2 = `/team/clients/${otherId}/edit`;
r = await staff.get(draft);
x = await staff.submit(draft, r.html, 'Send invoice', {});
r = await staff.get(edit2);
await staff.submit(edit2, r.html, 'name="logo"', { ...fields(otherName), status: 'archived' });
r = await staff.get(edit2);
check('a client with a sent invoice cannot be deleted', r.html.includes('kept for the books') && !r.html.includes('Delete client</button>'), r.html.match(/Delete client[\s\S]{0,300}/)?.[0]);

// staff who aren't admins don't see the delete section (checked by role in the action too: requireAdmin)
check('the archived client stays, with its invoice', (await staff.get(`/team/clients/${otherId}`)).status === 200 && (await staff.get(draft)).status === 200);

t.done();
