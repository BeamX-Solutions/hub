// End-to-end check of time tracking, submitting the real forms without JavaScript.
// Usage: node e2e-time.mjs <base url> <set-password token>
import { createHmac } from 'node:crypto';
const [base, token] = process.argv.slice(2);
const jar = new Map();
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const get = async (p, auth = true) => { const r = await fetch(base + p, { headers: auth ? { cookie: cookie() } : {}, redirect: 'manual' }); if (auth) store(r); return { status: r.status, html: await r.text(), loc: r.headers.get('location'), type: r.headers.get('content-type') }; };
const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
async function submit(p, html, marker, fields, nth = 0) {
  const forms = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).filter((f) => f.includes(marker));
  const form = forms[nth];
  if (!form) throw new Error(`no form "${marker}" on ${p}`);
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r);
  const html2 = await r.text();
  return { html: un(html2), loc: r.headers.get('location') ?? html2.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1] ?? '' };
}
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });

let r = await get(`/set-password?token=${token}`);
await submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await get('/two-factor/setup');
await submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('signed in', jar.has('hub_session'));
// Time tracking is off by default (BeamX bills fixed prices); switch it on for this test and off again at the end.
const setTime = async (on) => { const p = await get('/team/settings'); return submit('/team/settings', p.html, 'name="has_time_tracking"', on ? { time_tracking: 'on' } : {}); };
await setTime(true);

r = await get('/team/time');
check('time page loads', r.status === 200 && r.html.includes('Start timer') && r.html.includes('Log time'));
const clientId = r.html.match(/<select id="t-client"[\s\S]*?<option value="(\d+)"/)?.[1];
const log = async (fields) => { const page = await get('/team/time'); return submit('/team/time', page.html, 'name="duration"', { workedOn: today, clientId: clientId ?? '', projectId: '', taskId: '', billable: 'on', note: '', ...fields }); };
let x = await log({ duration: '1h 30m', note: 'e2e-entry-one' });
check('log "1h 30m"', x.html.includes('Logged 1h 30m'), x.html.slice(0, 0));
x = await log({ duration: '1:15', note: 'e2e-entry-two' });
check('log "1:15"', x.html.includes('Logged 1h 15m'));
x = await log({ duration: '45m', note: '=HYPERLINK("http://evil")', billable: '' });
check('log "45m" (not billable)', x.html.includes('Logged 45m'));
x = await log({ duration: 'abc' });
check('nonsense duration refused', x.html.includes('Enter how long'));
x = await log({ duration: '30' });
check('"30" (30 hours) refused', x.html.includes('up to 24 hours'));

r = await get('/team/time');
check('week shows entries and total 3h 30m', r.html.includes('e2e-entry-one') && r.html.includes('3h 30m'));
check('billable total 2h 45m', r.html.includes('2h 45m'));

// timer
x = await submit('/team/time', r.html, 'Start timer', { note: 'e2e-timer', clientId: '', projectId: '', taskId: '', billable: 'on' });
check('timer starts', x.html.includes('Timer started'));
r = await get('/team/time');
check('sidebar shows the running timer', r.html.includes('nav-link__live') && r.html.includes('Stop and log'));
x = await submit('/team/time', r.html, 'Stop and log', {});
check('timer stops and logs (1m)', x.html.includes('Stopped. Logged 1m'));
r = await get('/team/time');
await submit('/team/time', r.html, 'Start timer', { note: 'e2e-discard', clientId: '', projectId: '', taskId: '' });
r = await get('/team/time');
x = await submit('/team/time', r.html, 'Stop and log', { discard: '1' });
check('timer discard logs nothing', x.html.includes('Timer discarded'));

// task time
const tasks = await get('/team/tasks');
const taskPath = tasks.html.match(/href="(\/team\/tasks\/\d+)"/)?.[1];
if (taskPath) {
  const tp = await get(taskPath);
  check('task page has a Time card', tp.html.includes('logged') && tp.html.includes('Start timer'));
  x = await submit(taskPath, tp.html, 'name="duration"', { duration: '2h', workedOn: today, note: 'e2e-task-time', billable: 'on' });
  check('log time on a task', x.html.includes('Logged 2h'));
  const tp2 = await get(taskPath);
  check('task shows time logged', tp2.html.includes('e2e-task-time') && /2h(\s|<!-- -->)*logged/.test(tp2.html));
} else check('found a task to test', false);

// edit + delete
r = await get('/team/time');
const editPath = r.html.match(/href="(\/team\/time\/\d+)"/)?.[1];
const ep = await get(editPath);
x = await submit(editPath, ep.html, 'name="duration"', { duration: '2h 10m', workedOn: today, clientId: clientId ?? '', projectId: '', taskId: '', note: 'e2e-edited', billable: 'on' });
check('edit saves', x.loc.startsWith('/team/time?week='), x.loc);
const ep2 = await get(editPath);
x = await submit(editPath, ep2.html, 'name="op"', {}, 0).catch(() => null) ?? await submit(editPath, ep2.html, 'Delete entry', {});
check('delete entry', (x.loc ?? '').includes('deleted=1'), x.loc);

// report + csv
r = await get('/team/time/report');
check('report shows totals by client and person', r.status === 200 && r.html.includes('By client') && r.html.includes('By person'));
const csv = await get(`/team/time/report/csv?from=${today}&to=${today}`);
check('CSV download', csv.status === 200 && (csv.type ?? '').includes('text/csv') && csv.html.includes('"Date","Person"'));
check('CSV neutralises formulas', csv.html.includes(`"'=HYPERLINK`));
const anon = await get('/team/time/report/csv', false);
check('CSV refused without sign-in', anon.status === 401 || (anon.status >= 300 && anon.status < 400));
if (clientId) { const cp = await get(`/team/clients/${clientId}`); check('client page shows time this month', cp.html.includes('Time this month')); }

await setTime(false);
console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
