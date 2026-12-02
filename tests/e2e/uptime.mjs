// End-to-end check of uptime monitoring against the runner's fake site, submitting forms without JavaScript.
// Usage: node e2e-uptime.mjs <base url> <set-password token for a new admin> <cron secret>
import { createHmac } from 'node:crypto';
const [base, token, cronSecret] = process.argv.slice(2);
const SITE = process.env.E2E_FAKE_SITE ?? 'http://127.0.0.1:3299';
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
const setSite = (mode) => fetch(`${SITE}/set?mode=${mode}`).then((r) => r.text());
const tag = Date.now().toString(36);
const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).slice(0, 7);
const msg = (h) => (h.match(/role="(?:status|alert)"[^>]*>(?:<svg[\s\S]*?<\/svg>)?(?:<span>|<div class="notice__text">)([^<]*)/) ?? [])[1] ?? '';

await setSite('up');
const staff = mk();
let r = await staff.get(`/set-password?token=${token}`);
await staff.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await staff.get('/two-factor/setup');
await staff.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('staff signed in', staff.jar.has('hub_session'));
r = await staff.get('/team');
check('Uptime link in the sidebar', r.html.includes('href="/team/uptime"'));

// clients and their users
r = await staff.get('/team/clients');
const [c1, c2] = [...new Set([...r.html.matchAll(/href="\/team\/clients\/(\d+)"/g)].map((m) => m[1]))];
const invite = async (cid, who) => {
  const page = await staff.get(`/team/clients/${cid}`);
  const y = await staff.submit(`/team/clients/${cid}`, page.html, 'id="inv-role"', { name: who, email: `${who}-${tag}@example.test`, role: 'client_admin', clientId: cid });
  const link = y.html.match(/\/set-password\?token=([\w-]+)/)?.[1];
  const s = mk();
  const p = await s.get(`/set-password?token=${link}`);
  await s.submit(`/set-password?token=${link}`, p.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
  return s;
};
const client = await invite(c1, 'up-a');
const other = await invite(c2, 'up-b');

// validation
r = await staff.get('/team/uptime/new');
let x = await staff.submit('/team/uptime/new', r.html, 'name="url"', { clientId: c1, projectId: '', name: 'Bad', url: 'ftp://example.com', keyword: '', visibleToClient: 'on' });
check('non-web address refused', x.html.includes('Only http:// and https://'), msg(x.html));

// add the site
const name = `Acme site ${tag}`;
x = await staff.submit('/team/uptime/new', r.html, 'name="url"', { clientId: c1, projectId: '', name, url: `${SITE}/site`, keyword: 'Acme Ltd', visibleToClient: 'on' });
const mp = x.loc.replace(/\?.*/, '');
check('site added', /^\/team\/uptime\/\d+$/.test(mp), x.loc);
r = await staff.get(mp);
check('new site is waiting for its first check', r.html.includes('Waiting'));
// and a team-only one
r = await staff.get('/team/uptime/new');
x = await staff.submit('/team/uptime/new', r.html, 'name="url"', { clientId: c1, projectId: '', name: `Hidden ${tag}`, url: `${SITE}/site`, keyword: '' });
const hiddenPath = x.loc.replace(/\?.*/, '');

// the scheduled run
let c = await fetch(`${base}/api/cron/uptime`);
check('cron without the secret is refused', c.status === 401);
c = await fetch(`${base}/api/cron/uptime`, { headers: { authorization: 'Bearer wrong-secret-wrong-secret' } });
check('cron with a wrong secret is refused', c.status === 401);
c = await fetch(`${base}/api/cron/uptime`, { headers: { authorization: `Bearer ${cronSecret}` } });
const run = await c.json();
check('cron run checks the sites', c.status === 200 && run.ok && run.checked >= 2, JSON.stringify(run));
c = await fetch(`${base}/api/cron/uptime`, { headers: { authorization: `Bearer ${cronSecret}` } });
const again = await c.json();
check('an immediate second run skips sites just checked', again.ok && again.checked === 0, JSON.stringify(again));
r = await staff.get(mp);
check('site is Up with a response time', r.html.includes('>Up<') && / ms/.test(r.html));
check('SSL row explains http has none', r.html.includes('Not an https address'));

// goes down: first failure, then confirmed
await setSite('down');
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'value="check"', {});
check('first failure is not yet "down"', msg(x.html).includes('One more failure'), msg(x.html));
r = await staff.get(mp);
check('site shows Failing', r.html.includes('Failing'));
x = await staff.submit(mp, r.html, 'value="check"', {});
check('second failure marks it down and emails the team', msg(x.html).startsWith('Down:') && msg(x.html).includes('HTTP 503'), msg(x.html));
r = await staff.get(mp);
check('site page shows the outage as ongoing', r.html.includes('Ongoing') && r.html.includes('Down since'));
r = await staff.get('/team');
check('sidebar shows a red down count', r.html.includes('nav-link__count--bad'));
check('dashboard warns that a site is down', r.html.includes('A site is down') && r.html.includes(name));
r = await staff.get('/team/uptime');
check('uptime list shows it down with the error', r.html.includes(name) && r.html.includes('HTTP 503'));
r = await staff.get(`/team/clients/${c1}`);
check('client page lists the site', r.html.includes(name) && r.html.includes('Monitor a site'));

// client portal
r = await client.get('/portal');
check('client sees "Your sites" with a friendly status', r.html.includes('Your sites') && r.html.includes(name) && r.html.includes('Having problems'));
check("client doesn't see the team-only site or the error", !r.html.includes(`Hidden ${tag}`) && !r.html.includes('HTTP 503'));
r = await other.get('/portal');
check("another client doesn't see it", !r.html.includes(name));

// back up
await setSite('up');
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'value="check"', {});
check('recovery is reported and emailed', msg(x.html).startsWith('Back up'), msg(x.html));
r = await staff.get(mp);
check('outage is closed', !r.html.includes('Ongoing') && r.html.includes('HTTP 503'));
const pct = Number(r.html.match(/([\d.]+)%(?:<!-- -->)? over 30 days/)?.[1]);
check('uptime is under 100% now', pct > 0 && pct < 100, String(pct));
check('client sees it online again', (await client.get('/portal')).html.includes('Online'));

// keyword missing
await setSite('nokw');
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'value="check"', {});
check('a page without the keyword fails', msg(x.html).includes('"Acme Ltd" is missing from the page'), msg(x.html));
await setSite('up');
r = await staff.get(mp);
await staff.submit(mp, r.html, 'value="check"', {});

// pause
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'value="pause"', {});
check('pause', msg(x.html).startsWith('Paused'));
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'value="check"', {});
check("checks while paused aren't recorded", msg(x.html).includes("wasn't recorded"), msg(x.html));
check('paused site is hidden from the client', !(await client.get('/portal')).html.includes(name));
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'value="resume"', {});
check('resume', msg(x.html).startsWith('Resumed'));

// monthly report
r = await staff.get(`/team/reports/${c1}/${month}`);
check('monthly report has an uptime line for the site', r.html.includes('Your sites') && r.html.includes(name) && r.html.includes('1 outage'));
check('report leaves out the team-only site', !r.html.includes(`Hidden ${tag}`));

// edit: changing the address starts afresh
r = await staff.get(mp);
x = await staff.submit(mp, r.html, 'name="url"', { clientId: c1, projectId: '', name, url: `${SITE}/site?v=2`, keyword: 'Acme Ltd', visibleToClient: 'on' });
r = await staff.get(mp);
check('new address resets the status', x.loc.includes('saved=1') && r.html.includes('Waiting'));

// client can't reach team pages; delete
check('client cannot open the team page', (await client.get(mp)).status !== 200);
r = await staff.get(hiddenPath);
x = await staff.submit(hiddenPath, r.html, 'value="delete"', { confirm: '1' });
check('admin deletes a site', x.loc.includes('/team/uptime?deleted=1'), x.loc || msg(x.html));
check('deleted site is gone', (await staff.get(hiddenPath)).status === 404);

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
