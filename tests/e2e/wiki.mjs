// End-to-end check of the internal wiki, submitting forms without JavaScript.
// Usage: node e2e-wiki.mjs <base url> <set-password token for a new admin>
import { createHmac } from 'node:crypto';
const [base, token] = process.argv.slice(2);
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
const msg = (h) => (h.match(/role="(?:status|alert)"[^>]*>(?:<svg[\s\S]*?<\/svg>)?(?:<span>|<div class="notice__text">)([^<]*)/) ?? [])[1] ?? '';
const tag = Date.now().toString(36);
const signIn = async (tok) => {
  const s = mk();
  let r = await s.get(`/set-password?token=${tok}`);
  await s.submit(`/set-password?token=${tok}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
  r = await s.get('/two-factor/setup');
  await s.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
  return s;
};
const staff = await signIn(token);
check('staff signed in', staff.jar.has('hub_session'));
let r = await staff.get('/team');
check('Wiki link in the sidebar', r.html.includes('href="/team/wiki"'));
r = await staff.get('/team/wiki');
check('wiki home loads', r.status === 200 && r.html.includes('Search the wiki'));

// template
r = await staff.get('/team/wiki/new?template=sop');
check('SOP template pre-fills the page', r.html.includes('## Steps') && r.html.includes('1. First step') && r.html.includes('value="Procedures"'));

const A = `Deploy guide ${tag}`, B = `Server list ${tag}`;
const body = [
  '# Overview', 'Deploys go out **every Friday** with *care*.', 'Second line same paragraph.', '',
  '## Steps', '- [ ] Pull the latest code', '- [x] Run the tests', '1. one', '2. two', '',
  `See [[${B}]] and [[Nowhere ${tag}|the missing page]].`, 'Docs: [Next.js](https://nextjs.org/docs) and https://vercel.com/docs.', '',
  '```', 'npm run build && <b>not bold</b>', '```', '', '> Remember to tell the client.', '', '---', '## ', '',
  '<script>alert("x")</script> [click](javascript:alert(1)) <img src=x onerror=alert(1)>', `zebracorn-${tag} lives here.`,
].join('\n');
const create = async (fields) => { const p = await staff.get('/team/wiki/new'); return staff.submit('/team/wiki/new', p.html, 'name="body"', fields); };
let x = await create({ title: A, section: 'Deploys', clientId: '', body });
const pa = x.loc.replace(/\?.*/, '');
check('page created', /^\/team\/wiki\/\d+$/.test(pa), x.loc || msg(x.html));
r = await staff.get(pa);
const md = r.html.slice(r.html.indexOf('class="md"'), r.html.indexOf('</article>'));
check('headings, bold and italic render', md.includes('<h2>Overview</h2>') && md.includes('<strong>every Friday</strong>') && md.includes('<em>care</em>'), md.slice(0, 300));
check('line breaks inside a paragraph are kept', /<em>care<\/em>\.<br\/>Second line/.test(md));
check('step lists render numbered, without tick boxes', !md.includes('type="checkbox"') && md.includes('<ol><li>Pull the latest code</li>') && md.includes('md-done'));
check('numbered list renders', md.includes('<ol>'));
check('external links open in a new tab', md.includes('href="https://nextjs.org/docs" target="_blank"') && md.includes('href="https://vercel.com/docs"'));
check('a missing page link offers to create it', md.includes(`/team/wiki/new?title=Nowhere%20${tag}`) && md.includes('the missing page'));
check('code block keeps its text as text', md.includes('<pre class="md-pre"><code>npm run build &amp;&amp; &lt;b&gt;not bold&lt;/b&gt;</code></pre>'));
check('quote and rule render', md.includes('<blockquote>') && md.includes('<hr/>'));
check('script and img tags are shown as text, never run', !md.includes('<script') && md.includes('&lt;script&gt;') && !md.includes('<img'));
check('javascript: links are not links', !md.includes('href="javascript'));
check('"## " with no text does not hang the page', r.status === 200);

x = await create({ title: B, section: 'Deploys', clientId: '', body: 'Hosts' });
const pb = x.loc.replace(/\?.*/, '');
r = await staff.get('/team/clients');
const c1 = r.html.match(/href="\/team\/clients\/(\d+)"/)[1];
r = await staff.get(`${pb}/edit`);
x = await staff.submit(`${pb}/edit`, r.html, 'name="body"', { title: B, section: 'Deploys', clientId: c1, body: 'Hosts: Vercel', pinned: 'on' });
check('edit saves', x.loc.includes('saved=1'), x.loc || msg(x.html));
r = await staff.get(pa);
check('[[Page title]] now links to the page', new RegExp(`<a class="wiki-link" href="${pb}"`).test(r.html), r.html.match(/<a[^>]*wiki-link[^>]*>/)?.[0]);

// refusals
x = await create({ title: A.toUpperCase(), section: '', clientId: '', body: 'dup' });
check('duplicate title refused (any case)', msg(x.html).includes('already has that title'), msg(x.html));
x = await create({ title: `Creds ${tag}`, section: '', clientId: '', body: 'Server login\npassword: Hunter2024!' });
check('a pasted password is refused', msg(x.html).includes('Vault'), msg(x.html));
x = await create({ title: `Creds ok ${tag}`, section: '', clientId: '', body: 'Password: in the Vault' });
check('"in the Vault" is fine', x.loc.includes('saved=1'), msg(x.html));
x = await create({ title: `Bad [title] ${tag}`, section: '', clientId: '', body: '' });
check('titles with [ ] are refused', msg(x.html).includes('[ ]'), msg(x.html));

// history and restore
r = await staff.get(`${pa}/edit`);
x = await staff.submit(`${pa}/edit`, r.html, 'name="body"', { title: A, section: 'Deploys', clientId: '', body: 'Replaced text' });
r = await staff.get(`${pa}/history`);
const revs = [...new Set([...r.html.matchAll(/history\?rev=(\d+)/g)].map((m) => m[1]))];
check('history lists both versions', revs.length === 2, String(revs));
const oldest = revs[revs.length - 1];
r = await staff.get(`${pa}/history?rev=${oldest}`);
check('an old version can be read', r.html.includes(`zebracorn-${tag}`) && r.html.includes('Restore this version'));
x = await staff.submit(`${pa}/history?rev=${oldest}`, r.html, 'name="revId"', {});
check('restore', x.loc.includes('restored=1'), x.loc || msg(x.html));
r = await staff.get(pa);
check('restored text is back', r.html.includes(`zebracorn-${tag}`));
r = await staff.get(`${pa}/history`);
check('restoring adds a version (nothing lost)', new Set([...r.html.matchAll(/history\?rev=(\d+)/g)].map((m) => m[1])).size === 3);

// clashing edits
const e1 = await staff.get(`${pb}/edit`), e2 = await staff.get(`${pb}/edit`);
x = await staff.submit(`${pb}/edit`, e1.html, 'name="body"', { title: B, section: 'Deploys', clientId: c1, body: 'First editor', pinned: 'on' });
check('first editor saves', x.loc.includes('saved=1'));
x = await staff.submit(`${pb}/edit`, e2.html, 'name="body"', { title: B, section: 'Deploys', clientId: c1, body: 'Second editor', pinned: 'on' });
check('second editor is stopped, not overwriting', msg(x.html).includes('saved this page while you were editing'), msg(x.html));
check('first edit kept', (await staff.get(pb)).html.includes('First editor'));

// search, home, client page
r = await staff.get(`/team/wiki?q=zebracorn-${tag}`);
check('search finds text in the body with a snippet', r.html.includes(A) && r.html.includes(`zebracorn-${tag} lives here`));
r = await staff.get(`/team/wiki?q=${encodeURIComponent(B)}`);
check('search finds a title', r.html.includes(`href="${pb}"`));
r = await staff.get(`/team/wiki?q=nothing-${tag}`);
check('no results offers to start a page', r.html.includes('Nothing matches'));
r = await staff.get('/team/wiki?q=%25');
check('a % search is treated literally', r.status === 200 && !r.html.includes(A));
r = await staff.get('/team/wiki');
check('home groups by section and shows pinned', r.html.includes('Deploys') && r.html.includes('Pinned') && r.html.includes(B));
r = await staff.get(`/team/clients/${c1}`);
check('client page lists its wiki pages', r.html.includes(B) && r.html.includes('template=client'));

// pin, access, delete
r = await staff.get(pb);
x = await staff.submit(pb, r.html, 'value="unpin"', {});
check('unpin', msg(x.html).startsWith('Unpinned'));
const p2 = await staff.get(`/team/clients/${c1}`);
const inv = await staff.submit(`/team/clients/${c1}`, p2.html, 'id="inv-role"', { name: 'wiki-c', email: `wiki-c-${tag}@example.test`, role: 'client_admin', clientId: c1 });
const link = inv.html.match(/\/set-password\?token=([\w-]+)/)?.[1];
const client = mk();
r = await client.get(`/set-password?token=${link}`);
await client.submit(`/set-password?token=${link}`, r.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
check('client user cannot open the wiki', (await client.get('/team/wiki')).status !== 200 && (await client.get(pa)).status !== 200);
check('client portal never mentions the wiki', !(await client.get('/portal')).html.includes('/team/wiki'));
r = await staff.get(pb);
x = await staff.submit(pb, r.html, 'value="delete"', {});
check('admin deletes a page', x.loc.includes('/team/wiki?deleted=1'), x.loc || msg(x.html));
check('deleted page is 404', (await staff.get(pb)).status === 404);
r = await staff.get(pa);
check('links to the deleted page become "missing"', r.html.includes(`/team/wiki/new?title=${encodeURIComponent(B)}`));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
