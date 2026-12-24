// Signs in (with 2FA) and loads every team page, reporting status and any server error page.
import { createHmac } from 'node:crypto';
const [base, token] = process.argv.slice(2);
const jar = new Map();
const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const get = async (p) => { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return { status: r.status, html: await r.text(), loc: r.headers.get('location') }; };
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
async function submit(p, html, marker, fields) {
  const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return r.text();
}
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };

let r = await get(`/set-password?token=${token}`);
await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await get('/two-factor/setup');
const key = r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '');
await submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(key) });

const pages = ['/team', '/team/requests', '/team/requests?view=all', '/team/requests/new', '/team/tasks', '/team/tasks/new', '/team/weekly', '/team/weekly/new', '/team/clients', '/team/clients/new', '/team/projects', '/team/projects/new', '/team/kpis',
  '/team/renewals', '/team/renewals/new', '/team/vault', '/team/vault/new', '/team/vault/log', '/team/people', '/team/errors', '/team/errors?view=fixed', '/team/invoices', '/team/invoices/new', '/team/invoices/plans', '/team/invoices/plans/new', '/team/tasks/recurring', '/team/tasks/recurring/new', '/team/calendar', '/team/time', '/team/time/report', '/team/settings', '/team/reports', '/team/uptime', '/team/uptime/new', '/team/wiki', '/team/wiki/new', '/team/wiki/new?template=sop', '/team/reports/1/'+new Date().toISOString().slice(0,7), '/account', '/nope-404'];
// one detail page of each kind, picked from the list pages
for (const [list, re] of [['/team/requests?view=all', /href="(\/team\/requests\/\d+)"/], ['/team/tasks', /href="(\/team\/tasks\/\d+)"/], ['/team/clients', /href="(\/team\/clients\/\d+)"/], ['/team/vault', /href="(\/team\/vault\/\d+)"/], ['/team/renewals', /href="(\/team\/renewals\/\d+)"/]]) {
  const m = (await get(list)).html.match(re); if (m) pages.push(m[1]);
}
let bad = 0;
for (const p of pages) {
  const res = await get(p);
  const broken = /Application error|Internal Server Error|digest:/.test(res.html) || (res.status >= 500);
  const ok = p === '/nope-404' ? res.status === 404 : res.status === 200 && !broken;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'BAD '} ${res.status} ${p}${res.loc ? ' -> ' + res.loc : ''}`);
}
console.log(bad ? `${bad} page(s) failed` : 'all pages ok');
process.exit(bad ? 1 : 0);
