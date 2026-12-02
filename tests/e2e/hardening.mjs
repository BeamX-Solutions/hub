// Sign-in throttling and error tracking.
// Usage: node hardening.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { createHmac } from 'node:crypto';
const [base, token, , email] = process.argv.slice(2);
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&#39;/g, "'");
const mk = () => {
  const jar = new Map();
  const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    jar,
    async get(p) { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return { status: r.status, html: await r.text(), loc: r.headers.get('location') }; },
    async submit(p, html, marker, fields) {
      const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
      if (!form) throw new Error(`no form "${marker}" on ${p}`);
      const fd = new FormData();
      for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r);
      const t = await r.text(); return { status: r.status, html: un(t), loc: r.headers.get('location') ?? t.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1] ?? '' };
    },
  };
};
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };
const msg = (h) => (h.match(/role="(?:status|alert)"[^>]*>(?:<svg[\s\S]*?<\/svg>)?(?:<span>|<div class="notice__text">)([^<]*)/) ?? [])[1] ?? '';
const tag = Date.now().toString(36);
const PASSWORD = 'correct horse battery';
const staff = mk();
let r = await staff.get(`/set-password?token=${token}`);
await staff.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: PASSWORD, confirm: PASSWORD });
r = await staff.get('/two-factor/setup');
const secret = r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '');
await staff.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(secret) });
check('admin signed in', staff.jar.has('hub_session'));

// ---- sign-in throttling (per account)
const tryLogin = async (em, pw, ip) => {
  const s = mk();
  const page = await s.get('/login');
  const fd = { email: em, password: pw };
  if (!ip) return s.submit('/login', page.html, 'name="password"', fd);
  // the same submit, with a forwarded-for address (as Vercel sets it)
  const form = page.html.match(/<form[\s\S]*?<\/form>/g).find((f) => f.includes('name="password"'));
  const body = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) body.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
  for (const [k, v] of Object.entries(fd)) body.set(k, v);
  const res = await fetch(base + '/login', { method: 'POST', body, headers: { 'x-forwarded-for': ip }, redirect: 'manual' });
  const t = await res.text();
  return { html: un(t), loc: res.headers.get('location') ?? '' };
};
let x;
for (let i = 0; i < 8; i++) x = await tryLogin(email, `wrong-${i}`, '198.51.100.1');
check('wrong password says so', msg(x.html).includes('do not match'), msg(x.html) || x.html.replace(/<[^>]+>/g, ' ').replace(/s+/g, ' ').slice(0, 400));
x = await tryLogin(email, 'wrong-again', '198.51.100.1');
check('9th wrong password in 15 minutes is locked', msg(x.html).includes('Too many sign-in attempts'), msg(x.html));
x = await tryLogin(email, PASSWORD, '198.51.100.2');
check('even the right password is refused while locked (no guessing)', msg(x.html).includes('Too many sign-in attempts'), msg(x.html) || x.loc);
x = await tryLogin(`nobody-${tag}@example.test`, 'whatever', '198.51.100.2');
check('other accounts are not affected', msg(x.html).includes('do not match'), msg(x.html));

// ---- per network: 40 failures from one address, across many accounts
for (let i = 0; i < 40; i++) await tryLogin(`spray-${i}-${tag}@example.test`, 'guess', '203.0.113.7');
x = await tryLogin(`fresh-${tag}@example.test`, 'guess', '203.0.113.7');
check('one network guessing many accounts is locked', msg(x.html).includes('Too many sign-in attempts'), msg(x.html));
x = await tryLogin(`fresh-${tag}@example.test`, 'guess', '203.0.113.8');
check('a different network is not', msg(x.html).includes('do not match'), msg(x.html));

// ---- password reset requests
const reset = async (em) => { const s = mk(); const p = await s.get('/forgot-password'); return s.submit('/forgot-password', p.html, 'name="email"', { email: em }); };
const target = `reset-${tag}@example.test`;
for (let i = 0; i < 3; i++) x = await reset(target);
check('reset requests answer the same way', msg(x.html).includes('If that email has a Hub account'), msg(x.html));
x = await reset(target);
check('4th reset email in an hour is refused', msg(x.html).includes('Too many reset requests'), msg(x.html));

// ---- change password with a wrong current password
const acct = async (current) => { const p = await staff.get('/account'); return staff.submit('/account', p.html, 'name="current"', { current, password: 'another long password', confirm: 'another long password' }); };
for (let i = 0; i < 8; i++) x = await acct(`nope-${i}`);
check('wrong current password says so', msg(x.html).includes('current password is not right'), msg(x.html));
x = await acct(PASSWORD);
check('9th try at changing the password is locked', msg(x.html).includes('Too many wrong attempts'), msg(x.html));

// ---- error tracking
let e = await fetch(`${base}/api/test-error?id=${tag}`);
check('a server error returns 500', e.status === 500);
await fetch(`${base}/api/test-error?id=${tag}`);
await new Promise((res) => setTimeout(res, 800));
r = await staff.get('/team/errors');
check('errors page lists it', r.html.includes(`E2E test error ${tag}`), r.status);
check('repeats are grouped with a count', /2(<!-- -->)? time(<!-- -->)?s/.test(r.html));
check('sidebar shows open errors', r.html.includes('nav-link__count--bad') && r.html.includes('href="/team/errors"'));
e = await fetch(`${base}/api/errors`, { method: 'POST', body: JSON.stringify({ message: `anon-${tag}` }), headers: { 'content-type': 'application/json' } });
check('signed-out browsers cannot report errors', e.status === 204 && !(await staff.get('/team/errors')).html.includes(`anon-${tag}`));
const cookie = [...staff.jar].map(([k, v]) => `${k}=${v}`).join('; ');
await fetch(`${base}/api/errors`, { method: 'POST', body: JSON.stringify({ message: `browser-${tag}`, path: '/team/clients/12' }), headers: { 'content-type': 'application/json', cookie } });
r = await staff.get('/team/errors');
check('signed-in browser errors are recorded, with ids hidden', r.html.includes(`browser-${tag}`) && r.html.includes('/team/clients/[id]'));
x = await staff.submit('/team/errors', r.html, 'value="resolve-all"', {});
check('mark all fixed', x.html.includes('No open errors'));
r = await staff.get('/team/errors');
check('open list is empty', r.html.includes('No open errors'));
check('fixed list has them', (await staff.get('/team/errors?view=fixed')).html.includes(`E2E test error ${tag}`));
await fetch(`${base}/api/test-error?id=${tag}`);
await new Promise((res) => setTimeout(res, 800));
check('an error that comes back reopens', (await staff.get('/team/errors')).html.includes(`E2E test error ${tag}`));
check('a missing page is not an error', (await fetch(`${base}/team/clients/999999`, { headers: { cookie } })).status === 404 && !(await staff.get('/team/errors')).html.includes('999999'));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
