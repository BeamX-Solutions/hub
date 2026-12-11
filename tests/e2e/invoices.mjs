// End-to-end check of invoices, submitting the real forms without JavaScript.
// Usage: node e2e-invoices.mjs <base url> <set-password token for a new admin>
import { createHmac } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { emailLog } from './_helpers.mjs';
const [base, token] = process.argv.slice(2);
let pass = 0, failCount = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : failCount++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${extra}`}`); };
const mkSession = () => {
  const jar = new Map();
  const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, ...v] = kv.split('='); const val = v.join('='); if (!val || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, val); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const un = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
  return {
    jar,
    async get(p) { const r = await fetch(base + p, { headers: { cookie: cookie() }, redirect: 'manual' }); store(r); const buf = Buffer.from(await r.arrayBuffer()); return { status: r.status, html: buf.toString('latin1'), loc: r.headers.get('location'), type: r.headers.get('content-type') ?? '' }; },
    async submit(p, html, marker, fields) {
      const form = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marker));
      if (!form) throw new Error(`no form "${marker}" on ${p}`);
      const fd = new FormData();
      for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/)?.[1]; if (n) fd.append(n, un(m[0].match(/value="([^"]*)"/)?.[1] ?? '')); }
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      const r = await fetch(base + p, { method: 'POST', body: fd, headers: { cookie: cookie() }, redirect: 'manual' }); store(r);
      const t = await r.text();
      return { html: un(t), loc: r.headers.get('location') ?? t.match(/NEXT_REDIRECT;[a-z]+;([^;]+);/)?.[1] ?? '' };
    },
  };
};
const totp = (b32) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const o = []; for (const ch of b32) { val = (val << 5) | A.indexOf(ch); bits += 5; if (bits >= 8) { o.push((val >>> (bits - 8)) & 255); bits -= 8; } } const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', Buffer.from(o)).update(m).digest(); const x = h[19] & 15; return String((((h[x] & 127) << 24) | (h[x + 1] << 16) | (h[x + 2] << 8) | h[x + 3]) % 1e6).padStart(6, '0'); };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const hex = (s) => Buffer.from(s, 'latin1').toString('hex').toUpperCase();
/** Decompresses every stream in the PDF and looks for the text (literal or hex-encoded). */
const pdfHas = (body, s) => {
  const raw = Buffer.from(body, 'latin1');
  let all = body;
  let i = 0;
  while ((i = raw.indexOf('stream', i)) !== -1) {
    let start = i + 6; if (raw[start] === 0x0d) start++; if (raw[start] === 0x0a) start++;
    const end = raw.indexOf('endstream', start);
    if (end === -1) break;
    try { all += inflateSync(raw.subarray(start, end)).toString('latin1'); } catch {}
    i = end + 9;
  }
  return all.includes(s) || all.toUpperCase().includes(hex(s));
};

// staff
const staff = mkSession();
let r = await staff.get(`/set-password?token=${token}`);
await staff.submit(`/set-password?token=${token}`, r.html, 'name="token"', { password: 'correct horse battery', confirm: 'correct horse battery' });
r = await staff.get('/two-factor/setup');
await staff.submit('/two-factor/setup', r.html, 'name="d1"', { code: totp(r.html.match(/secret-key[^"]*">([A-Z2-7 ]+)</)[1].replace(/ /g, '')) });
check('staff signed in', staff.jar.has('hub_session'));

// Bank details are left blank in the code on purpose; fill in made-up ones, as an admin would in Settings.
r = await staff.get('/team/settings');
check('default terms are prefilled', r.status === 200 && r.html.includes('Due on Receipt'));
let saved = await staff.submit('/team/settings', r.html, 'name="bank_name"', { bank_name: 'Test Bank', bank_account_number: '0123456789', bank_account_name: 'BeamX Test Account' });
check('admin saves bank details in Settings', saved.html.includes('Settings saved.'));
r = await staff.get('/team/settings');
check('bank details are kept', r.html.includes('Test Bank') && r.html.includes('0123456789'));
const nextNo = Number(r.html.match(/id="invoice_next"[^>]*value="(\d+)"/)?.[1] ?? r.html.match(/value="(\d+)"[^>]*id="invoice_next"/)?.[1]);

r = await staff.get('/team/invoices/new');
const clientIds = [...r.html.matchAll(/<option value="(\d+)">/g)].map((m) => m[1]);
const [c1, c2] = clientIds;
check('new invoice form lists clients and the next number', clientIds.length >= 2 && r.html.includes(`INV-${nextNo}`));
const create = async (clientId, extra = {}) => {
  const page = await staff.get('/team/invoices/new');
  return staff.submit('/team/invoices/new', page.html, 'name="desc_0"', {
    clientId, issuedOn: today, dueOn: today, terms: 'Due on Receipt',
    desc_0: 'Customer Bookings Campaign', qty_0: '1', rate_0: '3,500,000', desc_1: 'Hosting (12 months)', qty_1: '2', rate_1: '50000', ...extra,
  });
};
let x = await create(c1, { rate_1: '' });
check('line without a rate refused', x.html.includes('Line 2: enter the rate'));
x = await create(c1);
const inv1 = x.loc.replace(/\?.*/, '');
check('create draft → its page', /^\/team\/invoices\/\d+$/.test(inv1), x.loc);
r = await staff.get(inv1);
check(`numbered INV-${nextNo}, total 3,600,000.00, draft`, r.html.includes(`INV-${nextNo}`) && r.html.includes('3,600,000.00') && r.html.includes('>Draft<'));
x = await create(c2);
const inv2 = x.loc.replace(/\?.*/, '');
r = await staff.get(inv2);
check('next invoice gets the next number', r.html.includes(`INV-${nextNo + 1}`));

// edit draft
r = await staff.get(`${inv1}/edit`);
x = await staff.submit(`${inv1}/edit`, r.html, 'name="desc_0"', { clientId: c1, issuedOn: today, dueOn: today, terms: 'Due on Receipt', desc_0: 'Customer Bookings Campaign', qty_0: '1', rate_0: '3500000', desc_1: 'Hosting (12 months)', qty_1: '3', rate_1: '50000' });
r = await staff.get(inv1);
check('edit draft recalculates (3,650,000.00)', r.html.includes('3,650,000.00'), x.loc);

// PDF
let pdf = await staff.get(`${inv1}/pdf`);
check('team PDF downloads', pdf.status === 200 && pdf.type.includes('application/pdf') && pdf.html.startsWith('%PDF'));
check('PDF carries the number, bank and total', pdfHas(pdf.html, `INV-${nextNo}`) && pdfHas(pdf.html, '0123456789') && pdfHas(pdf.html, 'NGN3,650,000.00'));
check('PDF has the BeamX logo image', pdf.html.includes('/DCTDecode'));
check('invoice page shows the logo image', r.html.includes('src="/invoice-logo.jpg"') && (await fetch(`${base}/invoice-logo.jpg`)).headers.get('content-type') === 'image/jpeg');

// client user at c1
r = await staff.get(`/team/clients/${c1}`);
const email = `inv${Date.now()}@example.test`;
x = await staff.submit(`/team/clients/${c1}`, r.html, 'id="inv-role"', { name: 'Invoice Client', email, role: 'client_admin', clientId: c1 });
const link = x.html.match(/\/set-password\?token=([\w-]+)/)?.[1];
const client = mkSession();
r = await client.get(`/set-password?token=${link}`);
await client.submit(`/set-password?token=${link}`, r.html, 'name="token"', { password: 'client password 123', confirm: 'client password 123' });
const inv1Id = inv1.split('/').pop(), inv2Id = inv2.split('/').pop();
r = await client.get('/portal/invoices');
check('client cannot see drafts', r.status === 200 && !r.html.includes(`INV-${nextNo}`));
check('draft detail and PDF are not found for the client', (await client.get(`/portal/invoices/${inv1Id}`)).status === 404 && (await client.get(`/portal/invoices/${inv1Id}/pdf`)).status === 404);

// send
r = await staff.get(inv1);
const logAt = (await emailLog()).at;
x = await staff.submit(inv1, r.html, 'Send invoice', {});
check('send invoice', x.html.includes('Sent.') || x.html.includes('Marked as sent'));
const invMail = (await emailLog(logAt)).lines.find((l) => l.includes(`Invoice INV-${nextNo}`));
check('the invoice email has its PDF attached', /attachments=INV-\d+ - .+\.pdf/.test(invMail ?? ""), invMail);
check('it comes from the person who sent it, with a copy to them', /from="[^"]+ at BeamX Solutions" <[^>]+@example.test> bcc=/.test(invMail ?? ''), invMail);
r = await client.get('/portal/invoices');
check('client sees the sent invoice', r.html.includes(`INV-${nextNo}`) && r.html.includes('Invoices'));
check('client can open it and download the PDF', (await client.get(`/portal/invoices/${inv1Id}`)).status === 200 && (await client.get(`/portal/invoices/${inv1Id}/pdf`)).type.includes('pdf'));
r = await staff.get(inv2);
await staff.submit(inv2, r.html, 'Send invoice', {});
check("client cannot open another client's invoice", (await client.get(`/portal/invoices/${inv2Id}`)).status === 404 && (await client.get(`/portal/invoices/${inv2Id}/pdf`)).status === 404);
check('client cannot use the team PDF link', (await client.get(`/team/invoices/${inv1Id}/pdf`)).status !== 200);

// payments
r = await staff.get(inv1);
x = await staff.submit(inv1, r.html, 'name="amount"', { amount: '9,999,999', paidOn: today, note: '' });
check('overpayment refused', x.html.includes('more than the balance due'));
x = await staff.submit(inv1, r.html, 'name="amount"', { amount: '1,000,000', paidOn: today, note: 'Transfer 1' });
check('part payment recorded', x.html.includes('Balance due: NGN 2,650,000.00'), x.html.match(/notice[^>]*>[\s\S]{0,200}/)?.[0]);
r = await staff.get(inv1);
check('shows Part paid', r.html.includes('Part paid'));
x = await staff.submit(inv1, r.html, 'name="amount"', { amount: '2650000', paidOn: today, note: 'Transfer 2' });
check('final payment marks it Paid', x.html.includes('Paid in full'));
pdf = await staff.get(`${inv1}/pdf`);
check('paid PDF says PAID with zero balance', pdfHas(pdf.html, 'PAID') && pdfHas(pdf.html, 'NGN0.00'));

// void + delete
r = await staff.get(inv2);
x = await staff.submit(inv2, r.html, 'name="op" value="void"', {});
check('void an unpaid sent invoice', x.html.includes('is void'));
x = await create(c1);
const inv3 = x.loc.replace(/\?.*/, '');
r = await staff.get(inv3);
x = await staff.submit(inv3, r.html, 'name="op" value="delete"', {});
check('delete a draft', x.loc.includes('deleted=1'), x.loc);

r = await staff.get('/team/invoices');
check('invoices list shows outstanding totals', r.status === 200 && r.html.includes('Outstanding'));
const anonymous = await fetch(`${base}${inv1}/pdf`, { redirect: 'manual' });
check('team PDF refused without sign-in', anonymous.status === 401 || (anonymous.status >= 300 && anonymous.status < 400));

console.log(`\n${pass} passed, ${failCount} failed`);
process.exit(failCount ? 1 : 0);
