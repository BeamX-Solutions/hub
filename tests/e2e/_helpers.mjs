// Shared bits for the newer end-to-end tests: a cookie-keeping browser that submits forms without JavaScript,
// signing in a new admin (password + two-step), and inviting a client user. Not a test itself (starts with "_").
import { createHmac } from 'node:crypto';

export function makeChecker() {
  const t = { pass: 0, fail: 0 };
  t.check = (name, ok, extra = '') => { ok ? t.pass++ : t.fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
  t.done = () => { console.log(`\n${t.pass} passed, ${t.fail} failed`); process.exit(t.fail ? 1 : 0); };
  return t;
}

export const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** The success or error message a form shows. */
export const msg = (h) => (h.match(/role="(?:status|alert)"[^>]*>(?:<svg[\s\S]*?<\/svg>)?(?:<span>|<div class="notice__text">)([^<]*)/) ?? [])[1] ?? '';

export function browser(base) {
  const jar = new Map();
  const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c) || /expires=Thu, 01 Jan 1970/i.test(c)) jar.delete(k); else jar.set(k, val); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    jar,
    async get(p) { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); return { status: r.status, html: (await r.text()).replace(/<!-- -->/g, ''), loc: r.headers.get('location'), type: r.headers.get('content-type') ?? '' }; },
    async submit(p, html, marker, fields = {}) {
      const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
      if (!form) throw new Error(`no form "${marker}" on ${p}`);
      const fd = new FormData();
      for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
      for (const [k, v] of Object.entries(fields)) { fd.delete(k); for (const x of [v].flat()) fd.append(k, x); }
      const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r);
      const t = await r.text(); return { status: r.status, html: un(t), loc: r.headers.get('location') ?? t.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1] ?? '' };
    },
  };
}

const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };

/** Signs in the admin the runner made (set-password link, then two-step setup). */
export async function signInStaff(base, token) {
  const s = browser(base);
  let r = await s.get(`/set-password?token=${token}`);
  await s.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
  r = await s.get('/two-factor/setup');
  await s.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
  return s;
}

/** The ids of the two clients the runner creates. */
export async function clientIds(staff) {
  const r = await staff.get('/team/clients');
  return [...new Set([...r.html.matchAll(/href="\/team\/clients\/(\d+)"/g)].map((m) => m[1]))];
}

/** Invites a client user at client `cid` and signs them in. Returns their browser and email. */
export async function inviteClient(base, staff, cid, who) {
  const email = `${who}-${Date.now().toString(36)}@example.test`;
  const page = await staff.get(`/team/clients/${cid}`);
  const x = await staff.submit(`/team/clients/${cid}`, page.html, 'id="inv-role"', { name: who, email, role: 'client_admin', clientId: cid });
  const link = x.html.match(/\/set-password\?token=([\w-]+)/)?.[1];
  const s = browser(base);
  const p = await s.get(`/set-password?token=${link}`);
  await s.submit(`/set-password?token=${link}`, p.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
  return { s, email };
}

/** A client opens a request in the portal. Returns its id. */
export async function openRequest(client, title, body = 'Please help') {
  const r = await client.get('/portal/requests/new');
  const x = await client.submit('/portal/requests/new', r.html, 'name="title"', { title, body, priority: 'normal', projectId: '' });
  return x.loc.match(/\/portal\/requests\/(\d+)/)?.[1];
}

/** Staff write on a request: a reply to the client, or an internal note. */
export async function teamWrite(staff, id, body, internal = false) {
  const r = await staff.get(`/team/requests/${id}`);
  return staff.submit(`/team/requests/${id}`, r.html, 'name="internal"', { body, internal: internal ? 'on' : '', status: '' });
}

/** The "[email skipped: …]" lines the app has logged since `since` (a length from an earlier call), and the new length. */
export async function emailLog(since = 0) {
  const log = await (await fetch(`${process.env.E2E_FAKE_SITE}/applog`)).text();
  return { lines: log.slice(since).split('\n').filter((l) => l.includes('[email skipped')), at: log.length };
}
