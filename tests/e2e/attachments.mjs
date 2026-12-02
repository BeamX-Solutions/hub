// End-to-end check of request attachments, submitting the real multipart forms without JavaScript.
// Usage: node e2e-attachments.mjs <base url> <set-password token for a new admin>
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
    async get(p) { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); const b = Buffer.from(await r.arrayBuffer()); return { status: r.status, html: b.toString('utf8'), bytes: b, type: r.headers.get('content-type') ?? '', loc: r.headers.get('location') }; },
    async submit(p, html, marker, fields, files = []) {
      const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
      if (!form) throw new Error(`no form "${marker}" on ${p}`);
      const fd = new FormData();
      for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      for (const f of files) fd.append('files', new Blob([f.bytes], { type: f.type }), f.name);
      const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r);
      const t = await r.text(); return { status: r.status, html: un(t), loc: r.headers.get('location') ?? t.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1] ?? '' };
    },
  };
};
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };
// A real 1x1 PNG, a tiny PDF, an SVG, and filler for size checks.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const tag = Date.now().toString(36);

const staff = mk();
let r = await staff.get(`/set-password?token=${token}`);
await staff.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await staff.get('/two-factor/setup');
await staff.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('staff signed in', staff.jar.has('hub_session'));

// two client users, at two different clients
r = await staff.get('/team/clients');
const [c1, c2] = [...r.html.matchAll(/href="\/team\/clients\/(\d+)"/g)].map((m) => m[1]);
const invite = async (cid, who) => {
  const page = await staff.get(`/team/clients/${cid}`);
  const x = await staff.submit(`/team/clients/${cid}`, page.html, 'id="inv-role"', { name: who, email: `${who}-${tag}@example.test`, role: 'client_admin', clientId: cid });
  const link = x.html.match(/\/set-password\?token=([\w-]+)/)?.[1];
  const s = mk();
  const p = await s.get(`/set-password?token=${link}`);
  await s.submit(`/set-password?token=${link}`, p.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
  return s;
};
const client = await invite(c1, 'att-a');
const other = await invite(c2, 'att-b');
check('two client users signed in', client.jar.has('hub_session') && other.jar.has('hub_session'));

// client opens a request with a screenshot and a PDF
r = await client.get('/portal/requests/new');
check('new request form has a file picker', r.html.includes('name="files"') && r.html.includes('type="file"'));
let x = await client.submit('/portal/requests/new', r.html, 'name="title"', { title: `Attach test ${tag}`, body: 'See screenshot', priority: 'normal', projectId: '' },
  [{ name: 'screen shot.png', type: 'image/png', bytes: PNG }, { name: 'brief.pdf', type: 'application/pdf', bytes: PDF }]);
const reqPath = x.loc.replace(/\?.*/, '');
check('request with files created', /^\/portal\/requests\/\d+$/.test(reqPath), x.loc);
r = await client.get(reqPath);
const fileIds = [...r.html.matchAll(/href="\/files\/(\d+)"/g)].map((m) => m[1]);
check('thread shows an image thumbnail and the PDF', r.html.includes('msg__thumb') && r.html.includes('brief.pdf') && fileIds.length >= 2);
const img = await client.get(`/files/${fileIds[0]}`);
check('client opens their image (same bytes)', img.status === 200 && img.type.startsWith('image/png') && img.bytes.equals(PNG), `${img.status} ${img.type}`);

// refused uploads
r = await client.get(reqPath);
x = await client.submit(reqPath, r.html, 'name="body"', { body: 'svg attempt' }, [{ name: 'evil.svg', type: 'image/svg+xml', bytes: SVG }]);
check('SVG refused', x.html.includes("can't be attached"));
x = await client.submit(reqPath, r.html, 'name="body"', { body: 'too big' }, [{ name: 'big.zip', type: 'application/zip', bytes: Buffer.alloc(Math.round(4.2 * 1024 * 1024), 1) }]);
check('over 4 MB refused with a clear message', x.html.includes('over 4 MB'), `status ${x.status}`);

// staff: internal note with a file, then a public reply with a file
const teamPath = reqPath.replace('/portal/', '/team/');
r = await staff.get(teamPath);
check('team sees the client files', r.html.includes('brief.pdf'));
await staff.submit(teamPath, r.html, 'name="body"', { body: 'internal with file', internal: 'on', status: '' }, [{ name: 'internal-notes.txt', type: 'text/plain', bytes: Buffer.from('secret team notes') }]);
r = await staff.get(teamPath);
await staff.submit(teamPath, r.html, 'name="body"', { body: 'public with file', status: '' }, [{ name: 'mockup.png', type: 'image/png', bytes: PNG }]);
r = await staff.get(teamPath);
const internalId = r.html.match(/href="\/files\/(\d+)"[^>]*class="msg__file"[\s\S]{0,400}internal-notes\.txt/)?.[1]
  ?? [...r.html.matchAll(/href="\/files\/(\d+)"/g)].map((m) => m[1]).find(async () => false);
const allTeam = [...r.html.matchAll(/href="\/files\/(\d+)"/g)].map((m) => m[1]);
const portalView = await client.get(reqPath);
const portalIds = [...portalView.html.matchAll(/href="\/files\/(\d+)"/g)].map((m) => m[1]);
const hidden = allTeam.filter((id) => !portalIds.includes(id));
check('internal-note file hidden from the client', !portalView.html.includes('internal-notes.txt') && hidden.length === 1);
check('public reply file visible to the client', portalView.html.includes('mockup.png') || portalIds.length > fileIds.length);
check('client cannot open the internal file by id', (await client.get(`/files/${hidden[0]}`)).status === 404);
const staffInternal = await staff.get(`/files/${hidden[0]}`);
check('staff can open the internal file', staffInternal.status === 200 && staffInternal.html.includes('secret team notes'));

// another client
check("another client cannot open this client's files", (await other.get(`/files/${fileIds[0]}`)).status === 404 && (await other.get(`/files/${fileIds[1]}`)).status === 404);
const anon = await fetch(`${base}/files/${fileIds[0]}`, { redirect: 'manual' });
check('signed-out visitor is sent to sign in', anon.status >= 300 && anon.status < 400);
check('unknown file id is not found', (await staff.get('/files/99999999')).status === 404);

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
