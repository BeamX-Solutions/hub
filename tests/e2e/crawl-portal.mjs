// Staff invites a client user (link from the success message), the client accepts, then every portal page is loaded.
import { createHmac } from 'node:crypto';
const [base, token] = process.argv.slice(2);
const mkJar = () => new Map();
let jar = mkJar();
const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const get = async (p) => { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return { status: r.status, html: await r.text(), loc: r.headers.get('location') }; };
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
async function submit(p, html, marker, fields) {
  const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
  if (!form) throw new Error('no form ' + marker + ' on ' + p);
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return r.text();
}
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };

// staff signs in
let r = await get(`/set-password?token=${token}`);
await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await get('/two-factor/setup');
await submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });

// staff invites a client admin at client 1, and logs work with a note
r = await get('/team/clients/1');
const email = `client${Date.now()}@example.test`;
const inv = await submit('/team/clients/1', r.html, 'id="inv-role"', { name: 'Portal Tester', email, role: 'client_admin', clientId: '1' });
const link = un(inv).match(/\/set-password\?token=([\w-]+)/)?.[1];
if (!link) { console.log('BAD could not get invite link'); process.exit(1); }
await submit('/team/clients/1', r.html, 'name="summary"', { summary: 'Checked backups', detail: 'Routine maintenance', visible: 'on' });

// client accepts and browses
jar = mkJar();
r = await get(`/set-password?token=${link}`);
await submit(`/set-password?token=${link}`, r.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
const pages = ['/portal', '/portal/requests', '/portal/requests?view=closed', '/portal/requests/new', '/portal/activity', '/portal/team', '/portal/invoices', '/portal/reports', '/account', '/team'];
const m = (await get('/portal/requests?view=closed')).html.match(/href="(\/portal\/requests\/\d+)"/) ?? (await get('/portal/requests')).html.match(/href="(\/portal\/requests\/\d+)"/);
if (m) pages.push(m[1]);
let bad = 0;
for (const p of pages) {
  const res = await get(p);
  const broken = /Application error|Internal Server Error/.test(res.html) || res.status >= 500;
  const ok = p === '/team' ? res.status >= 300 && res.status < 400 : res.status === 200 && !broken;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'BAD '} ${res.status} ${p}${res.loc ? ' -> ' + res.loc : ''}`);
}
const log = (await get('/portal/activity')).html;
const noted = log.includes('Checked backups') && log.includes('Routine maintenance');
console.log(`${noted ? 'ok  ' : 'BAD '} work log shows the new note line`);
const internal = (await get('/portal')).html.includes('SECRET-TEAM-NOTE');
console.log(`${!internal ? 'ok  ' : 'BAD '} portal never shows team-only renewal notes`);
if (!noted || internal) bad++;
console.log(bad ? `${bad} problem(s)` : 'all portal pages ok');
process.exit(bad ? 1 : 0);
