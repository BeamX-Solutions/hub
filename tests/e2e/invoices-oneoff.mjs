// One-off invoices: for someone who isn't a client in Hub. The name is required, the email and address optional; the
// invoice page, PDF, list and search show them; sending emails the PDF to the address on it (no portal link), or only
// marks it sent when there is none; a draft can switch between a client and a one-off; clients never see them.
// Usage: node invoices-oneoff.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { inflateSync } from 'node:zlib';
import postgres from 'postgres';
import { browser, clientIds, emailLog, inviteClient, makeChecker, msg, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const staff = await signInStaff(base, token);
t.check('staff signed in', staff.jar.has('hub_session'));
const cookie = (s) => [...s.jar].map(([k, v]) => `${k}=${v}`).join('; ');

/** Text in a PDF: every stream inflated, the text found as written or hex-encoded. */
const pdfText = async (path) => {
  const r = await fetch(base + path, { headers: { cookie: cookie(staff) } });
  const raw = Buffer.from(await r.arrayBuffer());
  let all = raw.toString('latin1');
  for (let i = 0; (i = raw.indexOf('stream', i)) !== -1;) {
    let start = i + 6; if (raw[start] === 0x0d) start++; if (raw[start] === 0x0a) start++;
    const end = raw.indexOf('endstream', start); if (end === -1) break;
    try { all += inflateSync(raw.subarray(start, end)).toString('latin1'); } catch {}
    i = end + 9;
  }
  return { r, has: (s) => all.includes(s) || all.toUpperCase().includes(Buffer.from(s, 'latin1').toString('hex').toUpperCase()) };
};

const line = { desc_0: 'Logo design', qty_0: '1', rate_0: '150000', issuedOn: today, dueOn: today, terms: 'Due on Receipt', notes: '', conditions: '' };
const create = async (fields) => {
  const p = await staff.get('/team/invoices/new');
  return staff.submit('/team/invoices/new', p.html, 'name="billName"', { ...line, ...fields });
};

let p = await staff.get('/team/invoices/new');
t.check('the form offers a one-off customer', p.html.includes('value="oneoff"') && p.html.includes('name="billName"') && p.html.includes('name="billAddress"'));

let x = await create({ clientId: 'oneoff', billName: '  ', billEmail: '', billAddress: '' });
t.check('a one-off needs a name', msg(x.html).includes('Enter the name'), msg(x.html) || x.loc);
x = await create({ clientId: 'oneoff', billName: 'Ada Stores', billEmail: 'not-an-email', billAddress: '' });
t.check('a bad email is refused', msg(x.html).includes('doesn’t look right'), msg(x.html) || x.loc);
x = await create({ clientId: '', billName: 'Ada Stores', billEmail: '', billAddress: '' });
t.check('choosing nobody is refused', msg(x.html).includes('Choose who the invoice is for'), msg(x.html) || x.loc);

const name = `Ada Stores ${tag}`;
x = await create({ clientId: 'oneoff', billName: `  ${name} `, billEmail: 'Ada@Example.test', billAddress: '12 Allen Avenue\r\n\r\n  Ikeja, Lagos  ' });
const id = x.loc?.match(/\/team\/invoices\/(\d+)/)?.[1];
t.check('one-off invoice created', !!id, msg(x.html) || x.loc);
const [row] = await sql`select client_id, bill_name, bill_email, bill_address, number from invoices where id = ${id ?? 0}`;
t.check('saved with no client and the details tidied', row && row.client_id === null && row.bill_name === name && row.bill_email === 'ada@example.test' && row.bill_address === '12 Allen Avenue\nIkeja, Lagos', JSON.stringify(row));

p = await staff.get(`/team/invoices/${id}`);
t.check('the page names them as one-off', p.html.includes(`${name} (one-off, not in Hub)`) && !p.html.includes('/team/clients/null'));
t.check('the address is on the invoice', p.html.includes('12 Allen Avenue') && p.html.includes('Ikeja, Lagos'));
t.check('Send says where it goes', p.html.includes('Emails the invoice with the PDF to ada@example.test'));
const pdf = await pdfText(`/team/invoices/${id}/pdf`);
t.check('PDF downloads, named after them', pdf.r.status === 200 && (pdf.r.headers.get('content-disposition') ?? '').includes(`${row.number} - ${name}.pdf`), pdf.r.headers.get('content-disposition'));
t.check('PDF bills them, with the address', pdf.has(name) && pdf.has('12 Allen Avenue') && pdf.has('Ikeja, Lagos'));

// The list and search
p = await staff.get('/team/invoices');
t.check('the list shows them, marked One-off', p.html.includes(name) && p.html.includes('One-off'));
p = await staff.get(`/team/search?q=${encodeURIComponent(name)}`);
t.check('search finds the invoice by their name', p.html.includes(`/team/invoices/${id}`));

// A draft can move to a client and back
const [acme] = await clientIds(staff);
p = await staff.get(`/team/invoices/${id}/edit`);
t.check('editing shows the one-off chosen with its details', /<option value="oneoff" selected/.test(p.html) && p.html.includes(`value="${name}"`), p.html.match(/<select id="clientId"[\s\S]*?<\/select>/)?.[0]?.slice(-200));
x = await staff.submit(`/team/invoices/${id}/edit`, p.html, 'name="billName"', { ...line, clientId: acme });
let [now] = await sql`select client_id, bill_name, bill_email, bill_address from invoices where id = ${id}`;
t.check('switched to a client: one-off details cleared', now.client_id === Number(acme) && now.bill_name === null && now.bill_email === null && now.bill_address === null, JSON.stringify(now));
p = await staff.get(`/team/invoices/${id}/edit`);
x = await staff.submit(`/team/invoices/${id}/edit`, p.html, 'name="billName"', { ...line, clientId: 'oneoff', billName: name, billEmail: 'ada@example.test', billAddress: '12 Allen Avenue' });
[now] = await sql`select client_id, bill_name from invoices where id = ${id}`;
t.check('and back to one-off', now.client_id === null && now.bill_name === name, JSON.stringify(now));

// Clients never see one-off invoices, sent or not
const client = await inviteClient(base, staff, acme, 'oneoffcheck');

// Send: emailed to them with the PDF, no portal link
p = await staff.get(`/team/invoices/${id}`);
const at = (await emailLog()).at;
x = await staff.submit(`/team/invoices/${id}`, p.html, 'Send invoice', {});
t.check('sending says it went to them', x.html.includes('ada@example.test will get an email from you with the PDF'), msg(x.html));
const mail = (await emailLog(at)).lines.find((l) => l.includes(`Invoice ${row.number}`));
t.check('emailed to them with the PDF', !!mail && mail.includes('to=ada@example.test') && /attachments=INV-\d+ - Ada Stores/.test(mail), mail);
t.check('the email has no portal link', !!mail && !mail.includes('link='), mail);
t.check('nobody at a client was emailed', !!mail && !mail.includes(client.email), mail);

let r = await client.s.get('/portal/invoices');
t.check('not in any client’s portal', r.status === 200 && !r.html.includes(row.number));
t.check('not openable from the portal', (await client.s.get(`/portal/invoices/${id}`)).status === 404 && (await client.s.get(`/portal/invoices/${id}/pdf`)).status === 404);

// Payment works as usual
p = await staff.get(`/team/invoices/${id}`);
x = await staff.submit(`/team/invoices/${id}`, p.html, 'name="paidOn"', { amount: '150000', paidOn: today, note: 'Transfer' });
t.check('payment recorded, now paid', x.html.includes('Paid in full') && (await sql`select status from invoices where id = ${id}`)[0].status === 'paid', msg(x.html));

// Without an email it is only marked sent
x = await create({ clientId: 'oneoff', billName: `Walk-in ${tag}`, billEmail: '', billAddress: '' });
const id2 = x.loc?.match(/\/team\/invoices\/(\d+)/)?.[1];
p = await staff.get(`/team/invoices/${id2}`);
t.check('without an email, Send says to share the PDF', p.html.includes('There’s no email address on it'));
const at2 = (await emailLog()).at;
x = await staff.submit(`/team/invoices/${id2}`, p.html, 'Send invoice', {});
t.check('marked sent, told to send the PDF', x.html.includes('download the PDF and send it to') && (await sql`select status from invoices where id = ${id2}`)[0].status === 'sent', msg(x.html));
t.check('no email went out', !(await emailLog(at2)).lines.some((l) => l.includes(`Walk-in ${tag}`) || l.includes('Invoice INV')));

await sql.end();
console.log(`\n${t.pass} passed, ${t.fail} failed`);
process.exitCode = t.fail ? 1 : 0;
