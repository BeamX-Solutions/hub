// Vault → Import: logins from a CSV or Excel sheet, checked first, secrets never sent back to the page.
// Usage: node vault-import.mjs <base url> <set-password token for a new admin>
import { crc32, deflateRawSync } from 'node:zlib';
import { browser, inviteClient, makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const t = makeChecker();
const { check } = t;
const tag = Date.now().toString(36);
const csvFile = (text, name = 'logins.csv') => new File([text], name, { type: 'text/csv' });

const staff = await signInStaff(base, token);
// React separates text pieces with <!-- --> markers; page loads strip them, form replies don't.
const submit0 = staff.submit;
staff.submit = async (...args) => { const res = await submit0(...args); return { ...res, html: res.html.replace(/<!-- -->/g, '') }; };
check('staff signed in', staff.jar.has('hub_session'));

// A client for rows to match, with a project whose address a row can be matched by.
const cname = `Zz Import ${tag}`;
let r = await staff.get('/team/clients/new');
let x = await staff.submit('/team/clients/new', r.html, 'name="name"', { name: cname, contact_name: 'Ada', contact_email: `imp-${tag}@example.test`, phone: '', website: '', notes: '' });
const cid = x.loc.match(/(\d+)$/)?.[1];
r = await staff.get(`/team/clients/${cid}`);
await staff.submit(`/team/clients/${cid}`, r.html, 'Add project', { name: 'Shop', url: `https://shop-${tag}.example.test`, hosting: '', repo: '', clientId: cid });

r = await staff.get('/team/vault');
check('the vault links to Import', r.html.includes('href="/team/vault/import"'));
r = await staff.get('/team/vault/import');
check('import page has a file field', r.status === 200 && r.html.includes('name="file"') && r.html.includes('Check the file'));
const page = r.html;

// ---- CSV: columns in any order, under other names, with an extra column
const P1 = `pw-one-${tag}`, P2 = `pw-two-${tag}`, P3 = `pw-three-${tag}`, NOTE = `note-${tag}`;
const csv = [
  'Platform;Login email;Password;Client;Website;Recovery phone;Remarks',
  `Vercel ${tag};dev@beamx.test;${P1};${cname};vercel.com;0800 111;${NOTE}`,
  `Namecheap ${tag};beamx;${P2};BeamX;namecheap.com;;`,
  `Shop admin ${tag};owner;"${P3};with;semicolons";;https://shop-${tag}.example.test/wp-admin;;`,
  `Mystery ${tag};someone;pw;Nobody Ltd ${tag};;;`,
  `Empty row ${tag};;;;;;`,
  ';;;;;;',
].join('\r\n');

x = await staff.submit('/team/vault/import', page, 'name="file"', { file: csvFile('﻿' + csv), mode: 'check' });
const h = x.html;
check('check lists the rows', h.includes(`Vercel ${tag}`) && h.includes(`Namecheap ${tag}`) && h.includes(`Shop admin ${tag}`));
check('check shows no password or note', ![P1, P2, P3, NOTE].some((s) => h.includes(s)));
check('4 to add, 1 left out', h.includes('4 to add, 1 left out'), h.match(/\d+ to add[^<]*/)?.[0]);
check('columns are recognised by their headings', h.includes('Platform → Name') && h.includes('Login email → Username') && h.includes('Website → Address'));
check('unknown columns go to notes', h.includes('Kept in each login') && h.includes('Recovery phone'));
check('the Client column matches a client', /Vercel [^<]*<\/td><td>Zz Import/.test(h.replace(/<div[^>]*>[^<]*<\/div>/g, '')));
check('a project address finds the client and project', new RegExp(`Shop admin ${tag}[\\s\\S]*?${cname}[\\s\\S]*?Shop<`).test(h));
check('an unknown client is flagged', h.includes(`No client called “Nobody Ltd ${tag}”`));
check('categories are guessed', /Vercel[\s\S]*?Hosting/.test(h) && /Namecheap[\s\S]*?Domain/.test(h) && /Shop admin[\s\S]*?Website admin/.test(h));
check('a row with nothing to log in with is skipped', h.includes('Nothing to log in with'));
check('the Add button appears with a count', h.includes('Add 4 logins'));
let list = await staff.get('/team/vault');
check('checking saves nothing', !list.html.includes(`Vercel ${tag}`));

x = await staff.submit('/team/vault/import', page, 'name="file"', { file: csvFile(csv), mode: 'import' });
check('import adds the new rows', msg(x.html).startsWith('Added 4 logins'), msg(x.html));
list = await staff.get('/team/vault');
check('they are in the vault', list.html.includes(`Vercel ${tag}`) && list.html.includes(`Shop admin ${tag}`) && list.html.includes(`Mystery ${tag}`));
check('the vault list still holds no secrets', ![P1, P2, P3, NOTE].some((s) => list.html.includes(s)));

const idOf = (label) => list.html.match(new RegExp(`href="/team/vault/(\\d+)"[^>]*>(?:<[^>]+>)*${label}`))?.[1];
const shopId = idOf(`Shop admin ${tag}`);
r = await staff.get(`/team/vault/${shopId}`);
let rv = await staff.submit(`/team/vault/${shopId}`, r.html, 'name="kind" value="password"', {});
check('a quoted password with separators survives', rv.html.includes(`${P3};with;semicolons`));
check('the URL kept its path', r.html.includes(`https://shop-${tag}.example.test/wp-admin`));
const vId = idOf(`Vercel ${tag}`);
r = await staff.get(`/team/vault/${vId}`);
rv = await staff.submit(`/team/vault/${vId}`, r.html, 'name="kind" value="notes"', {});
check('notes keep the extra column', rv.html.includes(NOTE) && rv.html.includes('Recovery phone: 0800 111'));
r = await staff.get('/team/vault/log');
check('each add is in the access log', (r.html.match(/added it/g) ?? []).length >= 4);

x = await staff.submit('/team/vault/import', page, 'name="file"', { file: csvFile(csv), mode: 'import' });
check('importing the same file again adds nothing', msg(x.html).includes('Nothing new to add') && x.html.includes('Already in the vault'), msg(x.html));

// ---- Excel: shared and inline strings, a number, a hidden sheet, and a sheet named after the client
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const shared = ['Service', 'Username', 'Password', `Supabase ${tag}`, 'admin@x.test', `Gmail & co ${tag}`];
const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>`
  : shared.includes(v) ? `<c r="${ref}" t="s"><v>${shared.indexOf(v)}</v></c>`
  : `<c r="${ref}" t="inlineStr"><is><r><t>${esc(v.slice(0, 3))}</t></r><r><t xml:space="preserve">${esc(v.slice(3))}</t></r></is></c>`);
const sheetXml = (rows) => `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
  rows.map((row, i) => `<row r="${i + 1}">${row.map(([col, v]) => cell(`${col}${i + 1}`, v)).join('')}</row>`).join('')}</sheetData></worksheet>`;
const XP = `xlsx-pw-${tag}`;
const parts = {
  '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
  'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="${esc(cname)}" sheetId="1" r:id="rId1"/><sheet name="Old" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': `<?xml version="1.0"?><sst>${shared.map((s) => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
  'xl/worksheets/sheet1.xml': sheetXml([
    [['A', 'Logins for the client']],
    [['A', 'Service'], ['B', 'Username'], ['C', 'Password']],
    [['A', `Supabase ${tag}`], ['B', 'admin@x.test'], ['C', XP]],
    [['A', `Gmail & co ${tag}`], ['B', 'mail@x.test'], ['C', 123456]],
  ]),
  'xl/worksheets/sheet2.xml': sheetXml([[['A', 'Service'], ['B', 'Password']], [['A', `Hidden ${tag}`], ['B', 'nope']]]),
};
const xlsx = zip(parts);
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: new File([xlsx], 'logins.xlsx'), mode: 'check' });
check('an Excel file is read (heading below a title row)', x.html.includes(`Supabase ${tag}`) && x.html.includes(`Gmail &amp; co ${tag}`) || x.html.includes(`Gmail & co ${tag}`), msg(x.html));
check('a sheet named after a client is theirs', new RegExp(`Supabase ${tag}[\\s\\S]*?${cname}`).test(x.html));
check('hidden sheets are ignored', !x.html.includes(`Hidden ${tag}`));
check('Excel categories are guessed', /Supabase[\s\S]*?Database/.test(x.html) && /Gmail[\s\S]*?Email/.test(x.html));
check('no Excel secret reaches the page', !x.html.includes(XP));
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: new File([xlsx], 'logins.xlsx'), mode: 'import' });
check('Excel rows are added', msg(x.html).startsWith('Added 2 logins'), msg(x.html));
list = await staff.get('/team/vault');
const gId = idOf(`Gmail &amp; co ${tag}`) ?? idOf(`Gmail & co ${tag}`);
r = await staff.get(`/team/vault/${gId}`);
rv = await staff.submit(`/team/vault/${gId}`, r.html, 'name="kind" value="password"', {});
check('a number cell becomes the password text', rv.html.includes('123456'));

// ---- bad files and who may import
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: new File([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])], 'old.xls'), mode: 'check' });
check('old .xls files get a clear message', msg(x.html).includes('Save As'), msg(x.html));
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: new File([Buffer.from('PK\x03\x04garbage')], 'bad.xlsx'), mode: 'check' });
check('a damaged file is refused politely', msg(x.html).includes('damaged'), msg(x.html));
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: csvFile('just,some,words\n1,2,3'), mode: 'check' });
check('a sheet without known headings explains what it needs', msg(x.html).includes('heading row'), msg(x.html));
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: new File([Buffer.alloc(2 * 1024 * 1024 + 10, 65)], 'big.csv'), mode: 'check' });
check('files over 2 MB are refused', msg(x.html).includes('over 2 MB'), msg(x.html));
const bomb = zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="a" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': ' '.repeat(30 * 1024 * 1024) });
x = await staff.submit('/team/vault/import', page, 'name="file"', { file: new File([bomb], 'bomb.xlsx'), mode: 'check' });
check('a zip bomb is refused', msg(x.html).includes('too large'), msg(x.html));

const { s: client } = await inviteClient(base, staff, cid, 'imp-client');
r = await client.get('/team/vault/import');
check('clients cannot open the import page', r.status !== 200 || !r.html.includes('name="file"'));
const anon = browser(base);
x = await anon.submit('/team/vault/import', page, 'name="file"', { file: csvFile(`Name,Password\nSneaky ${tag},x`), mode: 'import' });
list = await staff.get('/team/vault');
check('signed-out visitors cannot import', !list.html.includes(`Sneaky ${tag}`));

t.done();

/** A minimal .xlsx-style zip: deflated parts with central directory. */
function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name), crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, n, data); centrals.push(ch, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
