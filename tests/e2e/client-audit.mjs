// Edits to a client's details and its projects are recorded in the client's activity log:
// who changed which fields, old and new values (notes named, never quoted), for the team only.
// Usage: node client-audit.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { inviteClient, makeChecker, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const staff = await signInStaff(base, token);
const [me] = await sql`select id, name from users where email = ${adminEmail}`;
const [c] = await sql`insert into clients (name, phone, notes) values (${`Audit Co ${tag}`}, '0801 000 0000', 'Secret notes') returning id, name`;
const [p] = await sql`insert into projects (client_id, name, hosting) values (${c.id}, 'Website', 'Vercel') returning id`;
const entries = () => sql`select kind, summary, detail, actor_id, client_visible from activity where client_id = ${c.id} order by id`;

const edit = `/team/clients/${c.id}/edit`;
const fields = { name: c.name, contact_name: 'Ada', contact_email: '', phone: '0802 111 1111', website: '', notes: 'New secret notes', status: 'active' };
let r = await staff.get(edit);
let x = await staff.submit(edit, r.html, 'name="logo"', fields);
t.check('details saved', un(x.html).includes('Saved.'));
let log = await entries();
let e = log.find((a) => a.kind === 'client_edited');
t.check('the edit is logged with the fields that changed', e?.summary === 'Client details changed: contact name, phone, notes', e?.summary);
t.check('old and new values are kept', e?.detail?.includes('Phone: 0801 000 0000 → 0802 111 1111') && e.detail.includes('Contact name: (blank) → Ada'), e?.detail);
t.check('notes are named, not quoted', e?.detail?.includes('Notes edited') && !e.detail.includes('secret'), e?.detail);
t.check('it records who did it, for the team only', e?.actor_id === me.id && e.client_visible === false);

r = await staff.get(edit);
await staff.submit(edit, r.html, 'name="logo"', fields);
t.check('saving with no changes logs nothing', (await entries()).filter((a) => a.kind === 'client_edited').length === 1);

r = await staff.get(`/team/clients/${c.id}`);
t.check('the client page shows the change in its activity', un(r.html).includes('Client details changed: contact name, phone, notes') && un(r.html).includes('0802 111 1111'));

// project edit
x = await staff.submit(`/team/clients/${c.id}`, r.html, `name="id" value="${p.id}"`, { name: 'Website', url: 'https://audit.example.test', hosting: 'Netlify', repo_url: '', notes: '', status: 'active' });
e = (await entries()).find((a) => a.kind === 'project_edited');
t.check('a project edit is logged', e?.summary === 'Project Website changed: address, hosting', e?.summary || un(x.html).slice(0, 300));
t.check('with its old and new values', e?.detail?.includes('Hosting: Vercel → Netlify'), e?.detail);

// the client never sees these
const { s: client } = await inviteClient(base, staff, c.id, 'audit-a');
r = await client.get('/portal/activity');
t.check("the client's work log doesn't show them", r.status === 200 && !un(r.html).includes('changed:') && !un(r.html).includes('Public status page'));

await sql.end();
t.done();
