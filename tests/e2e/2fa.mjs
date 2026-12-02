// End-to-end check of staff two-step sign-in, submitting the real forms without JavaScript.
// Usage: node e2e-2fa.mjs <base url> <set-password token>
import { createHmac } from 'node:crypto';

const [base, token] = process.argv.slice(2);
const jar = new Map();
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };

function store(res) {
  for (const c of res.headers.getSetCookie()) {
    const [kv] = c.split(';');
    const [k, ...v] = kv.split('=');
    const val = v.join('=');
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

/** Finds the form containing `marker`, keeps its hidden inputs, adds `fields`, and posts it. */
async function submit(path, html, marker, fields) {
  const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
  const form = forms.find((f) => f.includes(marker));
  if (!form) throw new Error(`No form with "${marker}" on ${path}`);
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/name="([^"]*)"/)?.[1];
    const value = m[0].match(/value="([^"]*)"/)?.[1] ?? '';
    if (name) fd.append(name, unescape(value));
  }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const res = await fetch(base + path, { method: 'POST', body: fd, headers: { cookie: cookieHeader() }, redirect: 'manual' });
  store(res);
  return { status: res.status, location: res.headers.get('location'), html: await res.text() };
}

// Independent TOTP implementation (not the app's), so the test checks against the standard.
function totp(b32, offsetSteps = 0) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, val = 0; const out = [];
  for (const ch of b32.replace(/\s/g, '')) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offsetSteps));
  const h = createHmac('sha1', Buffer.from(out)).update(msg).digest();
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
const redirectedTo = (r) => r.location ?? (r.html.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1]) ?? '';

const PW = 'correct horse battery';
const EMAIL = process.argv[5] ?? 'admin@example.test';

// 1. Accept the invite: staff must go to 2FA setup, with no real session yet.
let r = await get(`/set-password?token=${token}`);
r = await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: PW, confirm: PW });
check('invite → 2FA setup', redirectedTo(r).startsWith('/two-factor/setup'), `status ${r.status} → ${redirectedTo(r)}`);
check('only a pending cookie, no session', jar.has('hub_pending') && !jar.has('hub_session'), [...jar.keys()].join(','));
r = await get('/team');
check('/team without 2FA → login', r.status >= 300 && r.status < 400 && r.location?.includes('/login'), `${r.status} ${r.location}`);

// 2. Setup: wrong code refused, right code turns it on.
r = await get('/two-factor/setup');
const secret = r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)?.[1]?.replace(/ /g, '');
check('setup page shows QR and key', !!secret && r.html.includes('<svg'), r.html.slice(0, 200));
const again = await get('/two-factor/setup');
check('reload keeps the same key', again.html.includes(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1]));
let s = await submit('/two-factor/setup', r.html, 'name="d1"', { code: '000000' === totp(secret) ? '111111' : '000000' });
check('wrong setup code refused', s.html.includes('That code is not right'), redirectedTo(s));
const setupCode = totp(secret);
s = await submit('/two-factor/setup', r.html, 'name="d1"', { code: setupCode });
check('right setup code → account page', redirectedTo(s).startsWith('/account?twofactor=new'), `${s.status} ${redirectedTo(s)}`);
check('now has a session, pending cookie gone', jar.has('hub_session') && !jar.has('hub_pending'), [...jar.keys()].join(','));

// 3. Recovery codes.
r = await get('/account?twofactor=new');
check('account page prompts for recovery codes', r.html.includes('create your recovery codes'));
s = await submit('/account', r.html, 'Create recovery codes', {});
const codes = [...s.html.matchAll(/<li>([a-z2-9]{5}-[a-z2-9]{5})<\/li>/g)].map((m) => m[1]);
check('10 recovery codes shown', codes.length === 10, `got ${codes.length}`);
r = await get('/team');
check('/team works with 2FA session', r.status === 200, `${r.status} ${r.location}`);

// 4. Sign out, sign back in: password alone is not enough.
jar.clear();
const login = async () => { const p = await get('/login'); return submit('/login', p.html, 'name="email"', { email: EMAIL, password: PW, next: '/team/tasks' }); };
r = await login();
check('login → 2FA step (keeps next)', redirectedTo(r).startsWith('/two-factor?next=%2Fteam%2Ftasks'), redirectedTo(r));
check('no session after password only', !jar.has('hub_session'));
let page = await get('/two-factor?next=%2Fteam%2Ftasks');
s = await submit('/two-factor?next=%2Fteam%2Ftasks', page.html, 'name="d1"', { code: setupCode });
check('code already used at setup is refused (replay)', s.html.includes('That code is not right'), redirectedTo(s));
s = await submit('/two-factor?next=%2Fteam%2Ftasks', page.html, 'name="d1"', { code: codes[0].toUpperCase() });
check('recovery code (any case) signs in → next page', redirectedTo(s) === '/team/tasks', redirectedTo(s));
check('session issued', jar.has('hub_session'));

// 5. Recovery codes work once; too many wrong codes locks the step.
jar.clear();
r = await login();
page = await get('/two-factor');
s = await submit('/two-factor', page.html, 'name="d1"', { code: codes[0] });
check('used recovery code refused', s.html.includes('That code is not right'));
let last;
for (let i = 0; i < 4; i++) last = await submit('/two-factor', page.html, 'name="d1"', { code: `xxxxx-xxxx${i}` });
check('5th wrong attempt locks', last.html.includes('Too many wrong codes'), last.html.match(/notice[^>]*>([^<]*)/)?.[1]);
s = await submit('/two-factor', page.html, 'name="d1"', { code: codes[1] });
check('even a valid code is refused while locked', s.html.includes('Too many wrong codes'));

// 6. Pending cookie cannot be used as a session cookie.
jar.set('hub_session', jar.get('hub_pending') ?? 'x');
r = await get('/team');
check('pending token rejected as session', r.status >= 300 && r.status < 400, `${r.status}`);

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
