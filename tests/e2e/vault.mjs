// End-to-end check of the credentials vault, submitting the real forms without JavaScript.
// Usage: node e2e-vault.mjs <base url> <set-password token> <email>
import { createHmac } from 'node:crypto';

const [base, token, , EMAIL] = process.argv.slice(2);
const jar = new Map();
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
function store(res) {
  for (const c of res.headers.getSetCookie()) {
    const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('=');
    if (!val || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) jar.delete(k); else jar.set(k, val);
  }
}
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
async function get(path, withCookies = true) {
  const res = await fetch(base + path, { headers: withCookies ? { cookie: cookieHeader() } : {}, redirect: 'manual' });
  if (withCookies) store(res);
  return { status: res.status, location: res.headers.get('location'), html: await res.text(), headers: res.headers };
}
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;|&#39;/g, "'");
async function submit(path, html, marker, fields, withCookies = true) {
  const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
  const form = forms.find((f) => f.includes(marker));
  if (!form) throw new Error(`No form with "${marker}" on ${path}`);
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/name="([^"]*)"/)?.[1]; const value = m[0].match(/value="([^"]*)"/)?.[1] ?? '';
    if (name) fd.append(name, unescape(value));
  }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const res = await fetch(base + path, { method: 'POST', body: fd, headers: withCookies ? { cookie: cookieHeader() } : {}, redirect: 'manual' });
  if (withCookies) store(res);
  return { status: res.status, location: res.headers.get('location'), html: await res.text() };
}
function totp(b32, offset = 0) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const out = [];
  for (const ch of b32.replace(/\s/g, '')) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = createHmac('sha1', Buffer.from(out)).update(msg).digest(); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
const redirectedTo = (r) => r.location ?? (r.html.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1]) ?? '';

// --- sign in as a staff admin with 2FA ---
const PW = 'correct horse battery';
let r = await get(`/set-password?token=${token}`);
r = await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: PW, confirm: PW });
r = await get('/two-factor/setup');
const myKey = r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '');
r = await submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(myKey) });
check('signed in with 2FA', jar.has('hub_session'), redirectedTo(r));

// --- the vault ---
const SECRET = 'S3cret!pass-' + Date.now(), NOTES = 'PIN 4321 and recovery mail', KEY = 'JBSWY3DPEHPK3PXP';
r = await get('/team/vault');
check('vault page loads', r.status === 200, String(r.status));
check('vault page is never cached', /no-store/.test(r.headers.get('cache-control') ?? ''), r.headers.get('cache-control'));

r = await get('/team/vault/new');
check('form fields avoid browser autofill names', r.html.includes('name="vaultPassword"') && !r.html.includes('name="password"'));
r = await submit('/team/vault/new', r.html, 'name="label"', {
  clientId: '', projectId: '', label: 'Test cPanel', category: 'hosting', url: 'cpanel.example.com',
  vaultUsername: 'beamx-admin', vaultPassword: SECRET, totpSecret: 'jbsw y3dp ehpk 3pxp', notes: NOTES,
});
const detailPath = redirectedTo(r).replace(/\?.*/, '');
check('add login → its page', /^\/team\/vault\/\d+$/.test(detailPath), redirectedTo(r));
const credId = detailPath.split('/').pop();

r = await get(detailPath);
check('detail page shows the login', r.html.includes('Test cPanel') && r.html.includes('beamx-admin'));
check('detail page HTML holds no password, key or notes', !r.html.includes(SECRET) && !r.html.includes(NOTES) && !r.html.includes(KEY));
check('URL saved with https://', r.html.includes('https://cpanel.example.com'));
const list = await get('/team/vault');
check('list HTML holds no secrets', !list.html.includes(SECRET) && !list.html.includes(NOTES) && list.html.includes('Test cPanel'));

let rv = await submit(detailPath, r.html, 'name="kind" value="password"', {});
check('reveal password returns it', rv.html.includes(SECRET));
rv = await submit(detailPath, r.html, 'name="kind" value="notes"', {});
check('reveal notes returns them', rv.html.includes(NOTES));
rv = await submit(detailPath, r.html, 'name="kind" value="code"', {});
const expected = [totp(KEY, -1), totp(KEY), totp(KEY, 1)];
const shownCode = rv.html.match(/\\?"value\\?":\\?"(\d{6})\\?"/)?.[1] ?? rv.html.match(/>(\d{6})</)?.[1];
check('2FA code matches an authenticator', !!shownCode && expected.includes(shownCode), `shown ${shownCode}, expected one of ${expected}`);

r = await get(detailPath);
check('access log records the reveals', r.html.includes('revealed the password') && r.html.includes('revealed the notes') && r.html.includes('viewed the 2FA code') && r.html.includes('added this login'));

// edit with blank password: keeps the stored one
r = await submit(detailPath, r.html, 'name="label"', {
  clientId: '', projectId: '', label: 'Test cPanel (main)', category: 'hosting', url: 'cpanel.example.com',
  vaultUsername: 'beamx-admin', vaultPassword: '', totpSecret: '', notes: '',
});
check('edit saves', redirectedTo(r).startsWith(detailPath), redirectedTo(r));
r = await get(detailPath);
rv = await submit(detailPath, r.html, 'name="kind" value="password"', {});
check('blank password on edit keeps the old one', rv.html.includes(SECRET) && r.html.includes('Test cPanel (main)'));

// bad 2FA key refused
r = await get(detailPath);
const bad = await submit(detailPath, r.html, 'name="label"', { clientId: '', projectId: '', label: 'x', category: 'hosting', url: '', vaultUsername: '', vaultPassword: '', totpSecret: 'not a key!', notes: '' });
check('invalid 2FA key refused', bad.html.includes("doesn&#x27;t look right") || bad.html.includes("doesn't look right"));

// no session: no secrets
const anon = await submit(detailPath, r.html, 'name="kind" value="password"', {}, false);
check('reveal without a session reveals nothing', !anon.html.includes(SECRET));
const anonPage = await get('/team/vault', false);
check('vault without a session → login', anonPage.status >= 300 && anonPage.status < 400 && (anonPage.location ?? '').includes('/login'), `${anonPage.status} ${anonPage.location}`);

// archive
r = await get(detailPath);
r = await submit(detailPath, r.html, 'name="op" value="archive"', {});
check('archive works', r.html.includes('is archived'));
const active = await get('/team/vault'), archived = await get('/team/vault?view=archived');
check('archived login leaves the main list', !active.html.includes('Test cPanel (main)') && archived.html.includes('Test cPanel (main)'));

const log = await get('/team/vault/log');
check('admin access log page lists events', log.status === 200 && log.html.includes('revealed the password'));

// stored encrypted (wait for the app's idle DB connection to close: the local PGlite server mixes up two at once)
await new Promise((res) => setTimeout(res, 23000));
const postgres = (await import('postgres')).default;
const sql = postgres(process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/postgres', { max: 1, prepare: false });
const [row] = await sql`select password, totp_secret, notes from credentials where id = ${Number(credId)}`;
check('stored values are encrypted (v1:…), not plain text',
  [row.password, row.totp_secret, row.notes].every((x) => x?.startsWith('v1:')) && !row.password.includes(SECRET));
await sql.end();

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
