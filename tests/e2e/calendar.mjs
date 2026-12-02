// End-to-end check of the calendar: a task, a renewal and an invoice show up on their days; filters and months work.
import { createHmac } from 'node:crypto';
const [base, token] = process.argv.slice(2);
const jar = new Map();
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
const get = async (p) => { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return { status: r.status, html: await r.text() }; };
async function submit(p, html, marker, fields) {
  const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
  if (!form) throw new Error(`no form "${marker}" on ${p}`);
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r);
  const t = await r.text(); return { html: un(t), loc: r.headers.get('location') ?? t.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1] ?? '' };
}
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };
const lagos = (offset = 0) => { const d = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const today = lagos(0), month = today.slice(0, 7), tag = Date.now().toString(36);

let r = await get(`/set-password?token=${token}`);
await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await get('/two-factor/setup');
await submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('signed in', jar.has('hub_session'));

// a task due today, a renewal in 3 days, an invoice due today (sent)
r = await get('/team/tasks/new');
await submit('/team/tasks/new', r.html, 'name="title"', { title: `cal-task-${tag}`, description: '', status: 'todo', priority: 'normal', dueOn: today, assigneeId: '', clientId: '', requestId: '', showToClient: 'on' });
r = await get('/team/renewals/new');
const clientId = r.html.match(/<select id="clientId"[\s\S]*?<option value="(\d+)"/)?.[1];
await submit('/team/renewals/new', r.html, 'name="expiresOn"', { clientId, projectId: '', kind: 'ssl', name: `cal-renewal-${tag}`, provider: '', expiresOn: lagos(3), cost: '', currency: 'NGN', notes: '', visibleToClient: 'on' });
r = await get('/team/invoices/new');
const inv = await submit('/team/invoices/new', r.html, 'name="desc_0"', { clientId, issuedOn: today, dueOn: today, terms: 'Due on Receipt', desc_0: 'Calendar test', qty_0: '1', rate_0: '1000' });
const invPath = inv.loc.replace(/\?.*/, '');
r = await get(invPath);
await submit(invPath, r.html, 'Send invoice', {});
const invNumber = r.html.match(/<h1>([^<]+)<\/h1>/)?.[1];

r = await get('/team/calendar');
check('calendar loads with this month', r.status === 200 && r.html.includes('as a list'));
check('task due today is on the calendar', r.html.includes(`cal-task-${tag}`));
check('renewal expiry is on the calendar', r.html.includes(`cal-renewal-${tag}`));
check('invoice due is on the calendar', !!invNumber && r.html.includes(`${invNumber} due`));
check('today is highlighted', r.html.includes('is-today'));

r = await get(`/team/calendar?month=${month}&show=renewal`);
check('filter to renewals only', r.html.includes(`cal-renewal-${tag}`) && !r.html.includes(`cal-task-${tag}`));
r = await get(`/team/calendar?month=${month}&who=mine`);
check('"my tasks" hides unassigned tasks', !r.html.includes(`cal-task-${tag}`) && r.html.includes(`cal-renewal-${tag}`));
const prev = new Date(`${month}-01T00:00:00Z`); prev.setUTCMonth(prev.getUTCMonth() - 2);
r = await get(`/team/calendar?month=${prev.toISOString().slice(0, 7)}`);
check('two months back loads without this month\'s items', r.status === 200 && !r.html.includes(`cal-task-${tag}`));
r = await get('/team/calendar?month=nonsense');
check('bad month falls back to this month', r.status === 200 && r.html.includes(`cal-task-${tag}`));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
