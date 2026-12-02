// End-to-end check of the time-tracking switch and monthly client reports, submitting forms without JavaScript.
// Usage: node e2e-reports.mjs <base url> <set-password token for a new admin>
import { createHmac } from 'node:crypto';
const [base, token] = process.argv.slice(2);
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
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
const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' }).slice(0, 7);
const tag = Date.now().toString(36);
const timeLink = (h) => h.includes('href="/team/time"');

const staff = mk();
let r = await staff.get(`/set-password?token=${token}`);
await staff.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await staff.get('/two-factor/setup');
await staff.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('staff signed in', staff.jar.has('hub_session'));

// ---- time tracking switch
const setTime = async (on) => { const p = await staff.get('/team/settings'); return staff.submit('/team/settings', p.html, 'name="has_time_tracking"', on ? { time_tracking: 'on' } : {}); };
await setTime(false);
r = await staff.get('/team');
check('time off: no Time link in the sidebar', r.status === 200 && !timeLink(r.html));
r = await staff.get('/team/time');
check('time off: /team/time explains it is off', r.html.includes('Time tracking is off') && r.html.includes('href="/team/settings"'));
check('time off: CSV export is 404', (await staff.get(`/team/time/report/csv?month=${month}`)).status === 404);
let x = await setTime(true);
check('turning time tracking on saves', x.html.includes('Settings saved.'));
r = await staff.get('/team');
check('time on: Time link is back', timeLink(r.html));
r = await staff.get('/team/time');
check('time on: /team/time shows the tracker', r.status === 200 && !r.html.includes('Time tracking is off'));
await setTime(false);
check('time off again: Time link hidden', !timeLink((await staff.get('/team')).html));

// ---- clients and their users
r = await staff.get('/team/clients');
const [c1, c2] = [...new Set([...r.html.matchAll(/href="\/team\/clients\/(\d+)"/g)].map((m) => m[1]))];
const clientName = async (cid) => (await staff.get(`/team/clients/${cid}`)).html.match(/<h1>([^<]+)<\/h1>/)?.[1];
const name1 = await clientName(c1);
const invite = async (cid, who) => {
  const page = await staff.get(`/team/clients/${cid}`);
  const y = await staff.submit(`/team/clients/${cid}`, page.html, 'id="inv-role"', { name: who, email: `${who}-${tag}@example.test`, role: 'client_admin', clientId: cid });
  const link = y.html.match(/\/set-password\?token=([\w-]+)/)?.[1];
  const s = mk();
  const p = await s.get(`/set-password?token=${link}`);
  await s.submit(`/set-password?token=${link}`, p.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
  return s;
};
const client = await invite(c1, 'rep-a');
const other = await invite(c2, 'rep-b');
check('two client users signed in', client.jar.has('hub_session') && other.jar.has('hub_session'));

// ---- this month's data for client 1: visible work, team-only work, an open request
r = await staff.get(`/team/clients/${c1}`);
await staff.submit(`/team/clients/${c1}`, r.html, 'name="summary"', { summary: `rep-work-${tag}`, detail: '', visible: 'on' });
r = await staff.get(`/team/clients/${c1}`);
await staff.submit(`/team/clients/${c1}`, r.html, 'name="summary"', { summary: `rep-hidden-${tag}`, detail: '' }); // visible unticked
r = await client.get('/portal/requests/new');
x = await client.submit('/portal/requests/new', r.html, 'name="title"', { title: `rep-req-${tag}`, body: 'Please', priority: 'normal', projectId: '' });
check('client opened a request', /^\/portal\/requests\/\d+/.test(x.loc), x.loc);

// ---- team overview
r = await staff.get('/team');
check('Reports link in the team sidebar', r.html.includes('href="/team/reports"'));
r = await staff.get('/team/reports');
check('overview defaults to last month', r.status === 200 && !r.html.includes('In progress'));
r = await staff.get(`/team/reports?month=${month}`);
check('this month is "in progress" and lists the client', r.html.includes('In progress') && r.html.includes(`/team/reports/${c1}/${month}`));
r = await staff.get('/team/reports?month=2099-01');
const lastLabel = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 2, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
check('a future month falls back to last month', r.status === 200 && r.html.includes(`<strong>${lastLabel}</strong>`) && !r.html.includes('January 2099'));
check('a future report page is 404', (await staff.get(`/team/reports/${c1}/2099-01`)).status === 404);
check('a nonsense report page is 404', (await staff.get(`/team/reports/${c1}/nope`)).status === 404);

// ---- report page (draft)
const rp = `/team/reports/${c1}/${month}`;
r = await staff.get(rp);
check('report shows client-visible work', r.status === 200 && r.html.includes(`rep-work-${tag}`));
check('report leaves out team-only work', !r.html.includes(`rep-hidden-${tag}`));
check('report lists the open request', r.html.includes(`rep-req-${tag}`));
check('report is a draft with a print button', r.html.includes('Draft') && r.html.includes('Print or save as PDF'));

// ---- portal before publishing
r = await client.get('/portal');
check('Reports tab in the portal', r.html.includes('href="/portal/reports"'));
r = await client.get('/portal/reports');
check('portal list has no report yet', r.status === 200 && !r.html.includes(`/portal/reports/${month}`));
check('unpublished report is 404 for the client', (await client.get(`/portal/reports/${month}`)).status === 404);

// ---- note, then publish
x = await staff.submit(rp, r = (await staff.get(rp)).html, 'name="note"', { note: `A busy month ${tag}` });
check('note saved', x.html.includes('Note saved.'));
r = await staff.get(rp);
check('note appears on the report', r.html.includes(`A busy month ${tag}`));
x = await staff.submit(rp, r.html, 'name="note"', { note: `A busy month ${tag}`, publish: '1' });
check('publish emails the client user', /Published\. [^<]*will get an email/.test(x.html), x.html.match(/Published[^<]{0,120}/)?.[0]);
r = await staff.get(rp);
check('team page shows Published', r.html.includes('Published') && r.html.includes('Unpublish'));
r = await staff.get(`/team/reports?month=${month}`);
check('overview counts it as published', /1(<!-- -->)? of (<!-- -->)?\d+(<!-- -->)? published/.test(r.html));

r = await client.get('/portal/reports');
check('client sees the month in their list', r.html.includes(`/portal/reports/${month}`));
r = await client.get(`/portal/reports/${month}`);
check('client opens the report with note and work', r.status === 200 && r.html.includes(`A busy month ${tag}`) && r.html.includes(`rep-work-${tag}`));
check('client report hides team-only work', !r.html.includes(`rep-hidden-${tag}`));
check('client report links requests to the portal', r.html.includes('href="/portal/requests/'));
check('client report has no team links', !r.html.includes('href="/team/'));

// ---- another client
r = await other.get(`/portal/reports/${month}`);
check("other client can't see it (404)", r.status === 404 && !r.html.includes(`rep-work-${tag}`));
r = await other.get('/portal/reports');
check("other client's list is empty", !r.html.includes(`/portal/reports/${month}`));
check('client cannot open the team report', (await client.get(rp)).status !== 200);

// ---- update, unpublish, republish
r = await staff.get(rp);
x = await staff.submit(rp, r.html, 'name="note"', { note: `Updated note ${tag}`, publish: '1' });
check('saving a published report updates it without re-publishing', x.html.includes('The client sees the updated report.'));
check('client sees the updated note', (await client.get(`/portal/reports/${month}`)).html.includes(`Updated note ${tag}`));
r = await staff.get(rp);
x = await staff.submit(rp, r.html, 'Unpublish', {});
check('unpublish', x.html.includes('Unpublished.'));
check('unpublished report is 404 again', (await client.get(`/portal/reports/${month}`)).status === 404);
r = await staff.get(rp);
x = await staff.submit(rp, r.html, 'name="note"', { note: `Updated note ${tag}`, publish: '1' });
check('publishing again sends no second email', x.html.includes('already emailed'), x.html.match(/Published[^<]{0,160}/)?.[0]);
check('client sees it again', (await client.get(`/portal/reports/${month}`)).status === 200);

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
