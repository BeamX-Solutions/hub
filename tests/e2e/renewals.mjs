// End-to-end check of the renewals tracker, submitting the real forms without JavaScript.
// Usage: node e2e-renewals.mjs <base url> <set-password token> <cron secret>
import { createHmac } from 'node:crypto';

const [base, token, CRON] = process.argv.slice(2);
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
async function get(path) {
  const res = await fetch(base + path, { headers: { cookie: cookieHeader() }, redirect: 'manual' });
  store(res);
  return { status: res.status, location: res.headers.get('location'), html: await res.text() };
}
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;|&#39;/g, "'");
async function submit(path, html, marker, fields) {
  const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
  const form = forms.find((f) => f.includes(marker));
  if (!form) throw new Error(`No form with "${marker}" on ${path}`);
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/name="([^"]*)"/)?.[1]; const value = m[0].match(/value="([^"]*)"/)?.[1] ?? '';
    if (name) fd.append(name, unescape(value));
  }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const res = await fetch(base + path, { method: 'POST', body: fd, headers: { cookie: cookieHeader() }, redirect: 'manual' });
  store(res);
  return { status: res.status, location: res.headers.get('location'), html: await res.text() };
}
function totp(b32) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const out = [];
  for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', Buffer.from(out)).update(msg).digest(); const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
const redirectedTo = (r) => r.location ?? (r.html.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1]) ?? '';
const lagosDay = (offset) => {
  const d = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10);
};

// --- sign in (staff, with 2FA) ---
const PW = 'correct horse battery';
let r = await get(`/set-password?token=${token}`);
r = await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: PW, confirm: PW });
r = await get('/two-factor/setup');
const key = r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '');
await submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(key) });
check('signed in', jar.has('hub_session'));

// --- add renewals ---
r = await get('/team/renewals/new');
const clientId = r.html.match(/<select id="clientId"[\s\S]*?<option value="(\d+)"/)?.[1];
check('form lists clients', !!clientId);
const add = async (name, offset, extra = {}) => {
  const page = await get('/team/renewals/new');
  const res = await submit('/team/renewals/new', page.html, 'name="expiresOn"', {
    clientId, projectId: '', kind: 'domain', name, provider: 'Truehost', expiresOn: lagosDay(offset),
    cost: '15,000', currency: 'NGN', notes: 'SECRET-TEAM-NOTE', autoRenew: '', visibleToClient: 'on', ...extra,
  });
  return redirectedTo(res).replace(/\?.*/, '');
};
const soonPath = await add('e2e-soon.ng', 5);
check('add renewal → its page', /^\/team\/renewals\/\d+$/.test(soonPath), soonPath);
const expiredPath = await add('e2e-expired.ng', -2);
const laterPath = await add('e2e-later.ng', 20);
const farPath = await add('e2e-far.ng', 200);

r = await get('/team/renewals');
check('list groups overdue / next 30 days / later', r.html.includes('>Overdue<') && r.html.includes('>Next 30 days<') && r.html.includes('>Later<'));
check('urgency badges', r.html.includes('Expires in 5 days') && r.html.includes('Expired 2 days ago'));
check('cost formatted in naira', r.html.includes('₦15,000'));
r = await get('/team');
check('dashboard shows renewals due', r.html.includes('Renewals due') && r.html.includes('e2e-soon.ng') && !r.html.includes('e2e-far.ng'));
check('sidebar shows a due count', /Renewals<\/span><span class="nav-link__count"/.test(r.html));
r = await get(`/team/clients/${clientId}`);
check('client page lists their renewals', r.html.includes('e2e-soon.ng') && r.html.includes('e2e-far.ng'));

// --- mark renewed ---
r = await get(soonPath);
const bad = await submit(soonPath, r.html, 'name="newExpiry"', { newExpiry: lagosDay(1) });
check('renewal date before current expiry refused', bad.html.includes('must be after'));
const ok = await submit(soonPath, r.html, 'name="newExpiry"', { newExpiry: lagosDay(370) });
check('mark renewed', ok.html.includes('renewed until'));
r = await get(soonPath);
check('expiry moved on', r.html.includes('in 370 days') && r.html.includes('Last renewed'));
r = await get(`/team/clients/${clientId}`);
check('renewal recorded in client activity', r.html.includes('Renewed domain e2e-soon.ng until'));

// --- daily reminder job ---
const cron = (auth) => fetch(`${base}/api/cron/renewals`, { headers: auth ? { authorization: auth } : {} });
check('reminder job refuses without the secret', (await cron(null)).status === 401);
check('reminder job refuses a wrong secret', (await cron('Bearer wrong-secret-xxxxxxxx')).status === 401);
const first = await (await cron(`Bearer ${CRON}`)).json();
check('reminders sent for expired + 20-day items', first.ok && first.items.includes('e2e-expired.ng') && first.items.includes('e2e-later.ng') && !first.items.includes('e2e-far.ng') && !first.items.includes('e2e-soon.ng'), JSON.stringify(first));
const second = await (await cron(`Bearer ${CRON}`)).json();
check('running again sends nothing new', second.ok && !second.items.includes('e2e-expired.ng') && !second.items.includes('e2e-later.ng'), JSON.stringify(second));
r = await get(laterPath);
check('renewal page lists the reminder sent', r.html.includes('30-day reminder'));

// --- stop tracking ---
r = await get(farPath);
r = await submit(farPath, r.html, 'name="op" value="stop"', {});
check('stop tracking', r.html.includes('No longer tracking'));
const tracked = await get('/team/renewals'), stopped = await get('/team/renewals?view=stopped');
check('stopped item leaves the main list', !tracked.html.includes('e2e-far.ng') && stopped.html.includes('e2e-far.ng'));

check('team notes never on the list page', !tracked.html.includes('SECRET-TEAM-NOTE'));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
