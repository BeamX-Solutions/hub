// Recurring tasks: schedules put tasks on the board ahead of time, without duplicates or pile-ups.
// Usage: node recurring.mjs <base url> <set-password token for a new admin> <cron secret>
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

// dates, as Hub shows them
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const show = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const nextMonthly = (day, anchor) => { const [y, m] = day.split('-').map(Number); const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(anchor, last))).toISOString().slice(0, 10); };

r = await staff.get('/team/tasks');
check('Tasks page links to recurring tasks', r.html.includes('href="/team/tasks/recurring"'));
r = await staff.get('/team/tasks/recurring');
check('recurring list loads', r.status === 200 && r.html.includes('New recurring task'));
r = await staff.get('/team/clients');
const c1 = r.html.match(/href="\/team\/clients\/(\d+)"/)[1];

const create = async (fields) => {
  const p = await staff.get('/team/tasks/recurring/new');
  return staff.submit('/team/tasks/recurring/new', p.html, 'name="frequency"', { description: '', priority: 'normal', assigneeId: '', clientId: '', showToClient: 'on', ...fields });
};

// 1. due in 2 days, appears 3 days before: the first task is made straight away
const due1 = shift(today, 2);
let x = await create({ title: `Plugin updates ${tag}`, frequency: 'monthly', nextDue: due1, leadDays: '3', clientId: c1 });
const s1 = x.loc.replace(/\?.*/, '');
check('recurring task created', /^\/team\/tasks\/recurring\/\d+$/.test(s1), x.loc || msg(x.html));
check('a task due soon is made straight away', x.loc.includes('saved=task'), x.loc);
r = await staff.get(s1);
check('its first task is listed', r.html.includes(`Due ${show(due1)}`));
check('next due moves on a month', r.html.includes(`next due ${show(nextMonthly(due1, Number(due1.slice(8))))}`), r.html.match(/next due [^,<]+/)?.[0]);
const taskPath = r.html.match(/href="(\/team\/tasks\/\d+)"/)[1];
r = await staff.get(taskPath);
check('the task says where it came from', r.html.includes('recurring task') && r.html.includes(`Plugin updates ${tag}`));
r = await staff.get('/team/tasks');
check('the task is on the board', r.html.includes(`Plugin updates ${tag}`));

// running the daily job again makes nothing new
let c = await fetch(`${base}/api/cron/renewals`, { headers: { authorization: `Bearer ${cronSecret}` } });
let j = await c.json();
check('the daily job runs', c.status === 200 && j.ok, JSON.stringify(j));
r = await staff.get(s1);
check('no duplicate task', (r.html.match(/>Due \d+ \w+ \d{4}</g) ?? []).length === 1, String(r.html.match(/>Due \d+ \w+ \d{4}</g)));

// 2. far off: nothing yet
x = await create({ title: `Quarterly review ${tag}`, frequency: 'quarterly', nextDue: shift(today, 20), leadDays: '7' });
check('a task due later waits', x.loc.includes('saved=1'), x.loc);
const s2 = x.loc.replace(/\?.*/, '');
r = await staff.get(s2);
check('"none yet" with when it will appear', r.html.includes('None yet. The first appears 7 days before'));

// 3. weekly, first due 40 days ago (missed runs): only one task, next due after today
x = await create({ title: `Backup check ${tag}`, frequency: 'weekly', nextDue: shift(today, -40), leadDays: '0' });
const s3 = x.loc.replace(/\?.*/, '');
r = await staff.get(s3);
check('missed weeks make one task, not six', (r.html.match(/>Due \d+ \w+ \d{4}</g) ?? []).length === 1, String(r.html.match(/>Due \d+ \w+ \d{4}</g)));
let next3 = shift(today, -40);
while (next3 <= today) next3 = shift(next3, 7);
check('next due is the first week after today', r.html.includes(`next due ${show(next3)}`), r.html.match(/next due [^,<]+/)?.[0]);

// 4. monthly on the 31st keeps to month ends
const [ty, tm] = today.split('-').map(Number);
const start = new Date(Date.UTC(ty, tm - 3, 31)).getUTCDate() === 31 ? `${new Date(Date.UTC(ty, tm - 3, 1)).toISOString().slice(0, 7)}-31` : `${new Date(Date.UTC(ty, tm - 4, 1)).toISOString().slice(0, 7)}-31`;
x = await create({ title: `Month end ${tag}`, frequency: 'monthly', nextDue: start, leadDays: '0' });
let expected = start;
while (expected <= today) expected = nextMonthly(expected, 31);
r = await staff.get(x.loc.replace(/\?.*/, ''));
check('"monthly on the 31st" lands on month ends', r.html.includes(`next due ${show(expected)}`), `${r.html.match(/next due [^,<]+/)?.[0]} expected ${show(expected)}`);

// pause / resume / delete
r = await staff.get(s2);
x = await staff.submit(s2, r.html, 'value="pause"', {});
check('pause', msg(x.html).startsWith('Paused'));
r = await staff.get('/team/tasks/recurring');
check('list shows it paused', r.html.includes('Paused'));
r = await staff.get(s2);
x = await staff.submit(s2, r.html, 'value="resume"', {});
check('resume', msg(x.html).startsWith('Resumed'));

// validation
x = await create({ title: 'x', frequency: 'monthly', nextDue: today, leadDays: '3' });
check('a too-short title is refused', !!msg(x.html) && !x.loc, msg(x.html));
x = await create({ title: `Bad lead ${tag}`, frequency: 'monthly', nextDue: today, leadDays: '5' });
check('an unknown lead time is refused', msg(x.html).includes('when the task should appear'), msg(x.html));

// edit
r = await staff.get(s1);
x = await staff.submit(s1, r.html, 'name="frequency"', { title: `Plugin updates ${tag} (edited)`, description: 'See the wiki', priority: 'high', assigneeId: '', clientId: c1, showToClient: 'on', frequency: 'monthly', nextDue: shift(today, 30), leadDays: '3' });
check('edit saves', x.loc.includes('saved='), x.loc || msg(x.html));
check('edited title shows', (await staff.get(s1)).html.includes('(edited)'));

// delete keeps the tasks it made
r = await staff.get(s1);
x = await staff.submit(s1, r.html, 'value="delete"', {});
check('delete', x.loc.includes('/team/tasks/recurring?deleted=1'), x.loc || msg(x.html));
r = await staff.get(taskPath);
check('its tasks stay on the board', r.status === 200 && r.html.includes(`Plugin updates ${tag}`));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
