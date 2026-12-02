// Maintenance plans: recurring invoices, drafts or sent automatically, and the client's "Your plan" card.
// Usage: node plans.mjs <base url> <set-password token for a new admin> <cron secret>
import { createHmac } from 'node:crypto';
const [base, token, cronSecret] = process.argv.slice(2);
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&#39;/g, "'");
const mk = () => {
  const jar = new Map();
  const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    jar,
    async get(p) { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return { status: r.status, html: (await r.text()).replace(/<!-- -->/g, ''), loc: r.headers.get('location') }; },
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
const staff = mk();
let r = await staff.get(`/set-password?token=${token}`);
await staff.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await staff.get('/two-factor/setup');
await staff.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('staff signed in', staff.jar.has('hub_session'));

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const show = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthName = (day, add = 0) => { const [y, m] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + add, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const nextMonthly = (day, anchor, months = 1) => { const [y, m] = day.split('-').map(Number); const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + months, Math.min(anchor, last))).toISOString().slice(0, 10); };

r = await staff.get('/team/invoices');
check('Invoices page links to plans', r.html.includes('href="/team/invoices/plans"'));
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
const client1 = await invite(c1, 'plan-a');
const client2 = await invite(c2, 'plan-b');

const create = async (fields) => {
  const p = await staff.get('/team/invoices/plans/new');
  return staff.submit('/team/invoices/plans/new', p.html, 'name="frequency"', { includes: '', notes: '', dueDays: '0', ...fields });
};

// 1. monthly, first invoice today, a draft for the team
const name1 = `Website care ${tag}`;
let x = await create({ clientId: c1, name: name1, includes: `Hosting and SSL\nMonthly backups ${tag}`, frequency: 'monthly', nextIssue: today, dueDays: '14',
  desc_0: 'Website care plan, {period}', qty_0: '1', rate_0: '50000', desc_1: 'Hosting', qty_1: '1', rate_1: '10,000', visibleToClient: 'on' });
const p1 = x.loc.replace(/\?.*/, '');
check('plan created', /^\/team\/invoices\/plans\/\d+$/.test(p1), x.loc || msg(x.html));
check('its first invoice is made straight away', x.loc.includes('saved=invoice'), x.loc);
r = await staff.get(p1);
const inv1 = r.html.match(/class="item-title" href="(\/team\/invoices\/\d+)">(INV-\d+)/);
check('the plan lists its invoice as a draft', !!inv1 && r.html.includes('Draft'), r.html.match(/Invoices it made[\s\S]{0,300}/)?.[0]);
check('next invoice moves on a month', r.html.includes(`next invoice ${show(nextMonthly(today, Number(today.slice(8))))}`), r.html.match(/next invoice [^<]+/)?.[0]);
check('price per period is shown', r.html.includes('₦60,000') && r.html.includes('a month'));
r = await staff.get(inv1[1]);
check('the invoice says which plan made it', r.html.includes(name1) && r.html.includes('plan'));
check('{period} becomes the month', r.html.includes(`Website care plan, ${monthName(today)}`));
check('terms and due date follow the plan', r.html.includes('Net 14') && r.html.includes(show(shift(today, 14))));
check('total adds up', r.html.includes('60,000.00'));

// the client sees the plan but not the draft
r = await client1.get('/portal');
check('client sees "Your plan" with what it includes', r.html.includes(`Your plan: ${name1}`) && r.html.includes(`Monthly backups ${tag}`) && r.html.includes('a month'));
r = await client1.get('/portal/invoices');
check('the draft is not in their portal yet', !r.html.includes(inv1[2]));
r = await client2.get('/portal');
check("another client doesn't see it", !r.html.includes(name1));

// the daily job makes no duplicate
let c = await fetch(`${base}/api/cron/renewals`, { headers: { authorization: `Bearer ${cronSecret}` } });
const j = await c.json();
check('the daily job runs', c.status === 200 && j.ok && j.planInvoices === 0, JSON.stringify(j));
r = await staff.get(p1);
check('still one invoice', (r.html.match(/>INV-\d+</g) ?? []).length === 1);

// 2. quarterly, sent automatically
const name2 = `Hosting plan ${tag}`;
x = await create({ clientId: c2, name: name2, frequency: 'quarterly', nextIssue: today, desc_0: 'Hosting, {period}', qty_0: '1', rate_0: '90000', autoSend: 'on', visibleToClient: 'on' });
const p2 = x.loc.replace(/\?.*/, '');
r = await staff.get(p2);
const inv2 = r.html.match(/>(INV-\d+)</)?.[1];
check('an automatic plan sends its invoice', !!inv2 && r.html.includes('Sent'), r.html.match(/Invoices it made[\s\S]{0,300}/)?.[0]);
r = await client2.get('/portal/invoices');
check('the client has the sent invoice', !!inv2 && r.html.includes(inv2));
const portalInv = r.html.match(/href="(\/portal\/invoices\/\d+)"/)?.[1];
r = await client2.get(portalInv);
check('quarter period is a range', r.html.includes(`Hosting, ${monthName(today)} – ${monthName(today, 2)}`));

// 3. later: nothing yet
x = await create({ clientId: c1, name: `Yearly domain ${tag}`, frequency: 'yearly', nextIssue: shift(today, 10), desc_0: 'Domain', qty_0: '1', rate_0: '15000' });
check('a future plan waits', x.loc.includes('saved=1'), x.loc);
r = await staff.get(x.loc.replace(/\?.*/, ''));
check('"none yet" with the first date', r.html.includes(`None yet. The first is made on ${show(shift(today, 10))}`));

// 4. missed months: one invoice, next date after today
const old = shift(today, -70);
x = await create({ clientId: c1, name: `Catch up ${tag}`, frequency: 'monthly', nextIssue: old, desc_0: 'Care', qty_0: '1', rate_0: '1000' });
r = await staff.get(x.loc.replace(/\?.*/, ''));
check('missed months make one invoice, not three', (r.html.match(/>INV-\d+</g) ?? []).length === 1);
let expected = old;
while (expected <= today) expected = nextMonthly(expected, Number(old.slice(8)));
check('next invoice is the first after today', r.html.includes(`next invoice ${show(expected)}`), r.html.match(/next invoice [^<]+/)?.[0]);

// validation
x = await create({ clientId: c1, name: `Empty ${tag}`, frequency: 'monthly', nextIssue: today });
check('a plan with nothing to bill is refused', msg(x.html).includes('Add at least one line'), msg(x.html));
x = await create({ clientId: '', name: `No client ${tag}`, frequency: 'monthly', nextIssue: today, desc_0: 'x', qty_0: '1', rate_0: '1' });
check('a plan needs a client', msg(x.html).includes('Choose which client'), msg(x.html));
x = await create({ clientId: c1, name: `Bad due ${tag}`, frequency: 'monthly', nextIssue: shift(today, 5), dueDays: '9', desc_0: 'x', qty_0: '1', rate_0: '1' });
check('an unknown payment term is refused', msg(x.html).includes('when payment is due'), msg(x.html));

// pause hides it from the client
r = await staff.get(p1);
x = await staff.submit(p1, r.html, 'value="pause"', {});
check('pause', msg(x.html).startsWith('Paused'));
check('a paused plan is hidden from the client', !(await client1.get('/portal')).html.includes(name1));
r = await staff.get(p1);
x = await staff.submit(p1, r.html, 'value="resume"', {});
check('resume', msg(x.html).startsWith('Resumed'));

// lists
r = await staff.get('/team/invoices/plans');
check('plans list shows plans and the monthly average', r.html.includes(name1) && r.html.includes(name2) && r.html.includes('Billed per month'));
r = await staff.get(`/team/clients/${c1}`);
check('client page lists its plans', r.html.includes(name1) && r.html.includes('New plan'));
check('client cannot open plans', (await client1.get('/team/invoices/plans')).status !== 200);

// delete keeps invoices
r = await staff.get(p1);
x = await staff.submit(p1, r.html, 'value="delete"', {});
check('delete', x.loc.includes('/team/invoices/plans?deleted=1'), x.loc || msg(x.html));
r = await staff.get(inv1[1]);
check('its invoice is kept', r.status === 200 && r.html.includes(inv1[2]));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
