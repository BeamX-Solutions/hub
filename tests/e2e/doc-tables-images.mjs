// Tables and images in wiki pages and weekly reports. Images are uploaded by the document editor's server action
// (called here the way the browser calls it), accepted only when their bytes are PNG, JPEG, GIF or WebP, and served
// at /files/doc/<key> to staff only. Pages show | tables | and only Hub's own images. The report rules read table rows
// under Backlog as lines and ignore images. The editor itself needs JavaScript, so check it in a browser too.
// Usage: node doc-tables-images.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { browser, clientIds, inviteClient, makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));

// The upload action's id, from the build, and a call to it as React sends one (a FormData argument).
const manifest = JSON.parse(readFileSync(path.join(process.cwd(), '.next', 'server', 'server-reference-manifest.json'), 'utf8'));
const actionId = Object.entries(manifest.node).find(([, v]) => v.exportedName === 'uploadDocImage' && v.filename.includes('doc-images'))?.[0];
t.check('the upload action is in the build', !!actionId);
const cookie = (s) => [...s.jar].map(([k, v]) => `${k}=${v}`).join('; ');
const upload = async (s, bytes, name, type) => {
  const fd = new FormData();
  fd.set('_1_image', new Blob([bytes], { type }), name);
  fd.set('0', '["$K1"]');
  const r = await fetch(`${base}/team/wiki/new`, { method: 'POST', body: fd, headers: { cookie: cookie(s), 'next-action': actionId, accept: 'text/x-component' }, redirect: 'manual' });
  const text = await r.text();
  return { status: r.status, src: text.match(/\/files\/doc\/[\w-]+/)?.[0], text };
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const up = await upload(staff, PNG, 'Home page.png', 'image/png');
t.check("a PNG uploads and gets an address", !!up.src, JSON.stringify(up.text).slice(0, 600) + " status " + up.status);
const key = up.src?.split('/').pop();
const [row] = await sql`select content_type, size_bytes from doc_images where key = ${key ?? ''}`;
t.check('it is recorded as a PNG', row?.content_type === 'image/png' && row.size_bytes === PNG.length, JSON.stringify(row));

const svg = await upload(staff, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'evil.png', 'image/png');
t.check('an SVG named .png is refused', !svg.src && svg.text.includes('Only PNG, JPEG, GIF and WebP'), svg.text.slice(0, 200));

let r = await fetch(base + up.src, { headers: { cookie: cookie(staff) } });
const got = Buffer.from(await r.arrayBuffer());
t.check('staff can open the image', r.status === 200 && r.headers.get('content-type') === 'image/png' && got.equals(PNG), `${r.status} ${r.headers.get('content-type')}`);
t.check('kept privately by the browser', /private/.test(r.headers.get('cache-control') ?? ''), r.headers.get('cache-control'));
r = await fetch(`${base}/files/doc/${'x'.repeat(22)}`, { headers: { cookie: cookie(staff) } }); await r.text();
t.check('an unknown image is not found', r.status === 404, String(r.status));
r = await fetch(base + up.src, { redirect: 'manual' }); await r.text();
t.check('signed out: sent to sign in', r.status >= 300 && r.status < 400 && (r.headers.get('location') ?? '').includes('/login'), String(r.status));
const [acme] = await clientIds(staff);
const client = await inviteClient(base, staff, acme, 'docimg');
r = await fetch(base + up.src, { headers: { cookie: cookie(client.s) } }); await r.text();
t.check('a client cannot open it', r.status === 404, String(r.status));
const byClient = await upload(client.s, PNG, 'x.png', 'image/png');
t.check('a client cannot upload', !byClient.src, byClient.text.slice(0, 120));

// A wiki page with a table and images, saved as the editor would write it.
const body = [
  'Before the table.', '',
  '| Site | Host | Monthly cost |',
  '| --- | --- | ---: |',
  `| Acme ${tag} | Netlify | 0 |`,
  '| Zed | WhoGoHost<br>moving soon | 5\\|000 |',
  '',
  `![Home page](${up.src})`, '',
  '![Tracker](https://evil.example/pixel.png)',
].join('\n');
let p = await staff.get('/team/wiki/new');
let x = await staff.submit('/team/wiki/new', p.html, 'name="body"', { title: `Hosting ${tag}`, section: '', clientId: '', body });
const wikiId = x.loc?.match(/\/team\/wiki\/(\d+)/)?.[1];
t.check('wiki page saved', !!wikiId, x.loc || msg(x.html));
p = await staff.get(`/team/wiki/${wikiId}`);
const table = p.html.match(/<table>[\s\S]*?<\/table>/)?.[0] ?? '';
t.check('the table is shown', /<th[^>]*>Site<\/th>/.test(table) && table.includes(`Acme ${tag}`), table.slice(0, 300));
t.check('right-aligned column kept', /<td style="text-align:right">0<\/td>/.test(table), table);
t.check('a line break in a cell is kept', /WhoGoHost<br\/>moving soon/.test(table), table);
t.check('an escaped | stays in the cell', table.includes('5|000'), table);
t.check('Hub’s image is shown', p.html.includes(`<img src="${up.src}" alt="Home page"`), p.html.match(/<img[^>]*>/g)?.join(' '));
t.check('an image from another site is not loaded', !p.html.includes('evil.example') && p.html.includes('Tracker'));
t.check('text before the table is a paragraph', p.html.includes('<p>Before the table.</p>'));

// A weekly report with a Backlog table and an image.
const report = [
  '## Backlog', '',
  '| Task | Who |',
  '| --- | --- |',
  `| Move Zed to Netlify ${tag} | me |`,
  `| Order business cards ${tag} | |`,
  '',
  `![Screenshot](${up.src})`,
].join('\n');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
p = await staff.get('/team/weekly/new');
x = await staff.submit('/team/weekly/new', p.html, 'name="body"', { body: report, week: today });
const reportId = x.loc?.match(/\/team\/weekly\/(\d+)/)?.[1];
t.check('report saved', !!reportId, x.loc || msg(x.html));
const sugg = await sql`select title from report_suggestions where report_id = ${reportId ?? 0} and kind = 'create_task' order by id`;
const titles = sugg.map((s) => s.title);
t.check('each table row becomes a suggested task', titles.some((s) => s.startsWith(`Move Zed to Netlify ${tag}`)) && titles.some((s) => s.startsWith(`Order business cards ${tag}`)), titles.join(' | '));
t.check('the header row and image are not tasks', !titles.some((s) => /^Task\b|Screenshot|files\/doc|---/.test(s)), titles.join(' | '));
p = await staff.get(`/team/weekly/${reportId}`);
t.check('the report shows its table and image', p.html.includes('<table>') && p.html.includes(`<img src="${up.src}"`));

await sql.end();
console.log(`\n${t.pass} passed, ${t.fail} failed`);
process.exitCode = t.fail ? 1 : 0;
