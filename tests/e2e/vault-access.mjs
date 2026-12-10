// Who can see a Vault login: admins see every login; other staff see logins shared with everyone (the default) or
// ones an admin has ticked them for. Hidden logins are hidden everywhere: list, page, reveal, search, client page.
// Usage: node vault-access.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHash, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { makeChecker, msg, signInStaff, un } from './_helpers.mjs';

const [base, token, , adminEmail] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

/** A new staff member (not an admin), signed in with a password and two-step. */
async function newStaff(name) {
  const [u] = await sql`insert into users (email, name, kind, role) values (${`${name}-${tag}@example.test`}, ${`${name} ${tag}`}, 'staff', 'staff') returning id`;
  const tok = randomBytes(32).toString('base64url');
  await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
    values (${createHash('sha256').update(tok).digest('hex')}, ${u.id}, 'invite', now() + interval '1 day')`;
  return { id: u.id, s: await signInStaff(base, tok) };
}

const admin = await signInStaff(base, token);
const ada = await newStaff('ada');
const ben = await newStaff('ben');
t.check('admin and two staff signed in', admin.jar.has('hub_session') && ada.s.jar.has('hub_session') && ben.s.jar.has('hub_session'));
const [acme] = await sql`select id from clients where name = 'Acme Bakery'`;

const addLogin = async (who, label, extra = {}) => {
  const r = await who.get('/team/vault/new');
  const x = await who.submit('/team/vault/new', r.html, 'name="vaultPassword"', {
    label, category: 'hosting', url: '', vaultUsername: 'admin', vaultPassword: `pw-${label}`, totpSecret: '', notes: '', clientId: String(acme.id), projectId: '', ...extra,
  });
  return Number(x.loc?.match(/\/team\/vault\/(\d+)/)?.[1]);
};

// ---- shared by default
const open = await addLogin(admin, `Shared cPanel ${tag}`);
t.check('a new login is shared with everyone by default', (await sql`select everyone from credentials where id = ${open}`)[0]?.everyone === true);
let r = await ada.s.get(`/team/vault/${open}`);
t.check('staff can open a shared login', r.status === 200 && un(r.html).includes('Everyone on the team can see this login.'));
t.check("staff don't get the access controls", !r.html.includes('Save who can see it'));

// ---- admin restricts a login to Ada
const secret = await addLogin(admin, `Bank login ${tag}`);
r = await admin.get(`/team/vault/${secret}`);
t.check('admins get the access controls with each non-admin listed', r.html.includes('Save who can see it') && r.html.includes(`ada ${tag}`) && r.html.includes(`ben ${tag}`));
let x = await admin.submit(`/team/vault/${secret}`, r.html, 'Save who can see it', { everyone: 'no', people: String(ada.id) });
t.check('access saved', msg(x.html).includes('Only admins and 1 other person'), msg(x.html));
t.check('the change is in the access log', (await sql`select 1 from credential_events where credential_id = ${secret} and action = 'access_changed'`).length === 1);

r = await ada.s.get(`/team/vault/${secret}`);
t.check('Ada (ticked) can open it', r.status === 200 && un(r.html).includes('shared with you and the admins only'));
x = await ada.s.submit(`/team/vault/${secret}`, r.html, 'value="password"', { kind: 'password' });
t.check('Ada can reveal the password', x.html.includes(`pw-Bank login ${tag}`), msg(x.html));

r = await ben.s.get(`/team/vault/${secret}`);
t.check('Ben (not ticked) gets "not found"', r.status === 404);
r = await ben.s.get('/team/vault');
t.check("it isn't in Ben's vault list", !un(r.html).includes(`Bank login ${tag}`) && un(r.html).includes(`Shared cPanel ${tag}`));
r = await ben.s.get(`/team/search?q=${encodeURIComponent(`Bank login ${tag}`)}`);
t.check("it isn't in Ben's search", r.status === 200 && !r.html.includes(`href="/team/vault/${secret}"`));
r = await ada.s.get(`/team/search?q=${encodeURIComponent(`Bank login ${tag}`)}`);
t.check("it is in Ada's search", r.html.includes(`href="/team/vault/${secret}"`));
const logins = async (who) => Number(un((await who.get(`/team/clients/${acme.id}`)).html).match(/Logins \((\d+)\)/)?.[1]);
t.check("the client page count leaves it out for Ben", (await logins(admin)) === (await logins(ben.s)) + 1);

// Ben tries the endpoints directly with Ada's page (a forged form)
r = await ada.s.get(`/team/vault/${secret}`);
x = await ben.s.submit(`/team/vault/${secret}`, r.html, 'value="password"', { kind: 'password' });
t.check("Ben can't reveal it by posting the form", !x.html.includes(`pw-Bank login ${tag}`));
t.check('and nothing was logged for him', (await sql`select 1 from credential_events where credential_id = ${secret} and user_id = ${ben.id}`).length === 0);
r = await admin.get(`/team/vault/${secret}`);
x = await ben.s.submit(`/team/vault/${secret}`, r.html, 'Save who can see it', { everyone: 'yes' });
t.check("staff can't change who sees a login", (await sql`select everyone from credentials where id = ${secret}`)[0].everyone === false, msg(x.html));
x = await ben.s.submit(`/team/vault/${open}`, (await admin.get(`/team/vault/${open}`)).html, 'Save who can see it', { everyone: 'no' });
t.check('not even on a login they can see', (await sql`select everyone from credentials where id = ${open}`)[0].everyone === true);

// ---- staff add a private login
const mine = await addLogin(ben.s, `Ben private ${tag}`, { restricted: 'on' });
t.check('staff can add a login only admins and they can see', (await sql`select everyone from credentials where id = ${mine}`)[0]?.everyone === false
  && (await sql`select user_id from credential_access where credential_id = ${mine}`).map((a) => a.user_id).join() === String(ben.id));
t.check('Ben sees his own private login', (await ben.s.get(`/team/vault/${mine}`)).status === 200);
t.check('Ada does not', (await ada.s.get(`/team/vault/${mine}`)).status === 404);
t.check('the admin does', (await admin.get(`/team/vault/${mine}`)).status === 200);
r = await admin.get('/team/vault');
t.check('the list marks logins not shared with everyone', un(r.html).includes('Admins + 1'));

// ---- back to everyone
r = await admin.get(`/team/vault/${secret}`);
x = await admin.submit(`/team/vault/${secret}`, r.html, 'Save who can see it', { everyone: 'yes', people: String(ada.id) });
t.check('sharing with everyone again', msg(x.html).includes('Everyone on the team') && (await ben.s.get(`/team/vault/${secret}`)).status === 200, msg(x.html));
t.check('the ticks are cleared', (await sql`select 1 from credential_access where credential_id = ${secret}`).length === 0);

await sql`delete from credentials where id in (${open}, ${secret}, ${mine})`;
await sql.end();
t.done();
