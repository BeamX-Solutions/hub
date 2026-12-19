// BeamX Lens sends won clients to /api/lens/clients, signed with LENS_SHARED_SECRET (Lens spec 0023).
// Usage: node lens-import.mjs <base url> <admin set-password token>
import { createHmac, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { clientIds, inviteClient, makeChecker, signInStaff } from './_helpers.mjs';
const [base, token] = process.argv.slice(2);
const { E2E_LENS_SECRET: secret, E2E_DATABASE_URL } = process.env;
const t = makeChecker();
const tag = Date.now().toString(36);
const sql = postgres(E2E_DATABASE_URL, { max: 1, prepare: false });
const now = () => Math.floor(Date.now() / 1000);

const sign = (ts, body, key = secret) => `v1=${createHmac('sha256', key).update(`${ts}.${body}`).digest('hex')}`;
async function send(payload, { ts = now(), signature, raw, sigBody } = {}) {
  const body = raw ?? JSON.stringify(payload);
  const headers = { 'content-type': 'application/json', 'x-lens-timestamp': String(ts) };
  if (signature !== null) headers['x-lens-signature'] = signature ?? sign(ts, sigBody ?? body);
  const res = await fetch(`${base}/api/lens/clients`, { method: 'POST', body, headers });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const lead = (over = {}) => ({
  lensUserId: randomUUID(), name: `Lens Co ${tag}`, contactName: 'Ada Obi', contactEmail: `ada-${tag}@example.test`,
  notes: `From BeamX Lens, sent by staff@beamx.test on 2026-12-19.\nBeacon 42/100, Needs work (2026-12-18)\nLens client page: https://lens.example.test/staff/clients/x`,
  sentBy: 'staff@beamx.test', ...over,
});
const clientCount = async () => (await sql`select count(*)::int as n from clients`)[0].n;

// ---- the signature is the only way in
const p = lead();
let before = await clientCount();
let r = await send(p, { signature: sign(now(), JSON.stringify(p), 'x'.repeat(40)) });
t.check('a wrong secret is refused', r.status === 401 && r.json.error === 'bad_signature', JSON.stringify(r));
r = await send(p, { ts: now() - 301 });
t.check('a timestamp over 5 minutes old is refused', r.status === 401, String(r.status));
r = await send(p, { ts: now() + 120 });
t.check('a timestamp more than a minute ahead is refused', r.status === 401, String(r.status));
r = await send(p, { sigBody: JSON.stringify(p).replace(':', ': ') });
t.check('a body changed by one space is refused', r.status === 401, String(r.status));
r = await send(p, { signature: null });
t.check('a missing signature is refused', r.status === 401, String(r.status));
r = await send(p, { signature: 'sha256=abc' });
t.check('a signature without v1= is refused', r.status === 401, String(r.status));
r = await send(p, { signature: `v1=${'z'.repeat(64)}` });
t.check('non hex is refused', r.status === 401, String(r.status));
r = await send(p, { ts: 'soon' });
t.check('a timestamp that is not a number is refused', r.status === 401, String(r.status));
t.check('nothing was created by a refused call', (await clientCount()) === before);

r = await send(null, { raw: JSON.stringify({ ...p, notes: 'x'.repeat(17 * 1024) }) });
t.check('a body over 16 KB is refused', r.status === 413, String(r.status));
r = await send({ ...p, contactEmail: 'not an email' });
t.check('a body that fails the schema is refused', r.status === 422 && r.json.error === 'invalid', JSON.stringify(r));
r = await send(null, { raw: '{not json' });
t.check('a body that is not JSON is refused', r.status === 422, String(r.status));

// ---- a new client: created, with one team-only activity entry and no email
r = await send(p);
t.check('a new client is created', r.status === 201 && r.json.outcome === 'created' && Number.isInteger(r.json.clientId), JSON.stringify(r));
const id = r.json.clientId;
const [row] = await sql`select * from clients where id = ${id}`;
t.check('the client holds the name, contact, notes and Lens id', row?.name === p.name && row.contact_name === 'Ada Obi' && row.contact_email === p.contactEmail && row.notes === p.notes && row.lens_user_id === p.lensUserId && row.status === 'active', JSON.stringify(row));
const acts = await sql`select * from activity where client_id = ${id}`;
t.check('one team-only lens_import entry, no actor', acts.length === 1 && acts[0].kind === 'lens_import' && !acts[0].client_visible && acts[0].actor_id === null && acts[0].summary === 'Added from Lens by staff@beamx.test', JSON.stringify(acts));
t.check('no portal user was made', (await sql`select count(*)::int as n from users where client_id = ${id}`)[0].n === 0);

// ---- sending again links to the same client and changes nothing
before = await clientCount();
r = await send({ ...p, name: 'Renamed in Lens', notes: 'new notes' });
t.check('a second send links to the same client', r.status === 200 && r.json.outcome === 'linked' && r.json.clientId === id, JSON.stringify(r));
const [again] = await sql`select name, notes from clients where id = ${id}`;
t.check('linking changes nothing visible', again.name === p.name && again.notes === p.notes && (await clientCount()) === before);
t.check('linking writes no activity', (await sql`select count(*)::int as n from activity where client_id = ${id}`)[0].n === 1);

// ---- an existing Hub client matched by contact email (any case), and Lens id filled in once
const staff = await signInStaff(base, token);
const [c1, c2] = (await clientIds(staff)).map(Number);
const hubEmail = `owner-${tag}@example.test`;
await sql`update clients set contact_email = ${hubEmail}, lens_user_id = null where id = ${c1}`;
const byContact = lead({ contactEmail: hubEmail.toUpperCase() });
r = await send(byContact);
t.check('an existing client is matched by contact email', r.status === 200 && r.json.outcome === 'linked' && r.json.clientId === c1, JSON.stringify(r));
t.check('its empty Lens id is filled in', (await sql`select lens_user_id from clients where id = ${c1}`)[0].lens_user_id === byContact.lensUserId);
r = await send(lead({ contactEmail: hubEmail }));
const [kept] = await sql`select lens_user_id from clients where id = ${c1}`;
t.check('a different Lens id never overwrites a set one', r.json.clientId === c1 && kept.lens_user_id === byContact.lensUserId, JSON.stringify(r));

// ---- matched through a client user's email
const user = await inviteClient(base, staff, c2, 'lensuser');
r = await send(lead({ contactEmail: user.email }));
t.check('a client user\'s email matches their client', r.status === 200 && r.json.clientId === c2, JSON.stringify(r));

// ---- two sends at once make one client
const race = lead({ contactEmail: `race-${tag}@example.test` });
const both = await Promise.all([send(race), send(race)]);
const raced = await sql`select id from clients where lens_user_id = ${race.lensUserId}`;
t.check('a race makes one client', raced.length === 1 && both.every((x) => x.json.clientId === raced[0].id) && both.some((x) => x.json.outcome === 'created'), JSON.stringify(both));
t.check('a race writes one activity entry', (await sql`select count(*)::int as n from activity where client_id = ${raced[0].id}`)[0].n === 1);

// ---- too many calls in a minute
let limited = false;
for (let i = 0; i < 35 && !limited; i++) limited = (await send(p, { signature: 'v1=bad' })).status === 429;
t.check('more than 30 calls a minute are refused', limited);

await sql.end();
t.done();
