// The KPI page (step 1): Hub's own numbers for a month, compared with the month before. Seeds March 2019 with known
// payments, invoices, clients, requests, milestones and site outages, so the figures are exact whatever else the
// other tests add, then removes them. Also: staff only, the month picker and the sidebar link.
// Usage: node kpis.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { inviteClient, makeChecker, signInStaff, un } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const admin = await signInStaff(base, token);
const [oldSetting] = await sql`select value from settings where key = 'reply_within_hours'`;
await sql`insert into settings (key, value) values ('reply_within_hours', '24') on conflict (key) do update set value = '24'`;

// ---- March 2019 (and a little of February)
const at = (s) => new Date(`${s}+01:00`);
const [k1] = await sql`insert into clients (name, created_at, lens_user_id) values (${`KPI One ${tag}`}, ${at('2019-03-05T09:00:00')}, ${`lens-${tag}`}) returning id`;
const [k2] = await sql`insert into clients (name, created_at) values (${`KPI Two ${tag}`}, ${at('2019-03-20T09:00:00')}) returning id`;
const [k3] = await sql`insert into clients (name, created_at) values (${`KPI Feb ${tag}`}, ${at('2019-02-10T09:00:00')}) returning id`;
const clientIds = [k1.id, k2.id, k3.id];

const invoice = async (client, n, f) => (await sql`
  insert into invoices (number, client_id, status, issued_on, due_on, total, subtotal, amount_paid, currency)
  values (${`KPI-${tag}-${n}`}, ${client}, ${f.status}, ${f.issued}, ${f.due ?? f.issued}, ${f.total}, ${f.total}, ${f.paid ?? 0}, ${f.currency ?? 'NGN'})
  returning id`)[0].id;
const pay = (inv, amount, on) => sql`insert into invoice_payments (invoice_id, amount, paid_on) values (${inv}, ${amount}, ${on})`;
const i1 = await invoice(k1.id, 1, { status: 'paid', issued: '2019-03-02', total: 100000, paid: 100000 });
await pay(i1, 60000, '2019-03-10');
await pay(i1, 40000, '2019-03-25');
const i2 = await invoice(k1.id, 2, { status: 'sent', issued: '2019-03-15', due: '2019-04-14', total: 500, paid: 200, currency: 'USD' });
await pay(i2, 200, '2019-03-28');
await invoice(k1.id, 3, { status: 'draft', issued: '2019-03-01', total: 999 });
const i4 = await invoice(k3.id, 4, { status: 'paid', issued: '2019-02-01', total: 30000, paid: 30000 });
await pay(i4, 30000, '2019-02-20');

// requests: replied after 2 h (an internal note at 1 h doesn't count), after 100 h, never; one logged by the team
const [cu] = await sql`insert into users (email, name, kind, role, client_id) values (${`kpi-client-${tag}@example.test`}, 'KPI Client', 'client', 'client_member', ${k1.id}) returning id`;
const [su] = await sql`insert into users (email, name, kind, role) values (${`kpi-staff-${tag}@example.test`}, 'KPI Staff', 'staff', 'staff') returning id`;
const request = async (by, when) => (await sql`insert into requests (client_id, title, created_by, created_at) values (${k1.id}, 'KPI request', ${by}, ${at(when)}) returning id`)[0].id;
const comment = (req, by, when, internal = false) => sql`insert into request_comments (request_id, author_id, body, internal, created_at) values (${req}, ${by}, 'Reply', ${internal}, ${at(when)})`;
const r1 = await request(cu.id, '2019-03-04T10:00:00');
await comment(r1, su.id, '2019-03-04T11:00:00', true);
await comment(r1, su.id, '2019-03-04T12:00:00');
const r2 = await request(cu.id, '2019-03-06T10:00:00');
await comment(r2, cu.id, '2019-03-06T11:00:00');
await comment(r2, su.id, '2019-03-10T14:00:00');
await request(cu.id, '2019-03-08T10:00:00');
await request(su.id, '2019-03-09T10:00:00');

// milestones on a client project: on time, finished late, overdue; one on BeamX's own project is left out
const [cp] = await sql`insert into projects (client_id, name) values (${k1.id}, 'KPI site') returning id`;
const [op] = await sql`insert into projects (client_id, name) values (null, ${`KPI internal ${tag}`}) returning id`;
await sql`insert into milestones (project_id, name, due_on, completed_at) values
  (${cp.id}, 'On time', '2019-03-10', ${at('2019-03-09T12:00:00')}),
  (${cp.id}, 'Late', '2019-03-20', ${at('2019-03-25T12:00:00')}),
  (${cp.id}, 'Overdue', '2019-03-28', null),
  (${op.id}, 'Internal', '2019-03-15', null)`;

// sites: one down for 1% of March (446.4 of 44,640 minutes), one never down
const site = async (client, name) => (await sql`insert into monitors (client_id, name, url, created_at, last_checked_at, paused_at)
  values (${client}, ${name}, 'https://kpi.example.test', ${at('2019-02-01T00:00:00')}, ${at('2019-04-01T00:00:00')}, null) returning id`)[0].id;
const s1 = await site(k1.id, `Shaky ${tag}`);
await site(k2.id, `Steady ${tag}`);
await sql`insert into monitor_outages (monitor_id, started_at, ended_at) values (${s1}, ${at('2019-03-10T00:00:00')}, ${at('2019-03-10T07:26:24')})`;

// ---- the page
let r = await admin.get('/team');
const nav = r.html.match(/<nav id="sidebar-nav"[\s\S]*?<\/nav>/)?.[0] ?? '';
t.check('the dashboard has a KPI card linking to the page', un(r.html).includes("This month's KPIs") && r.html.includes('href="/team/kpis"'));
t.check('the sidebar no longer lists KPIs', nav.includes('href="/team/tasks"') && !nav.includes('/team/kpis'));
t.check('the card shows the headline figures', un(r.html).includes('Collected so far') && un(r.html).includes('New clients') && un(r.html).includes('Answered within 24 h'));
r = await admin.get('/team/kpis');
t.check('the page opens on this month', r.status === 200 && un(r.html).includes('so far'), String(r.status));

r = await admin.get('/team/kpis?month=2019-03');
const html = un(r.html);
const card = (label) => html.split('class="card stat').find((s) => s.includes(label)) ?? '';
t.check('March 2019 compared with February', html.includes('March 2019, compared with February 2019'));
t.check('collected: naira and dollars kept apart', card('Collected in Mar').includes('₦100,000') && card('Collected in Mar').includes('200') && card('Collected in Mar').includes('3 payments recorded'), card('Collected in Mar').slice(0, 300));
t.check('with February to compare', card('Collected in Mar').includes('Feb: ₦30,000'));
t.check('invoiced counts sent and paid invoices, not drafts', card('Invoiced in Mar').includes('2 invoices sent') && !card('Invoiced in Mar').includes('999'));
t.check('new clients in the month, and from Lens', /stat__value">2</.test(card('New clients in Mar')) && card('New clients in Mar').includes('1 from BeamX Lens') && card('New clients in Mar').includes('Feb: 1'));
t.check('paying clients over three months', /stat__value">2</.test(card('Paying clients')), card('Paying clients').slice(0, 200));
t.check('median first reply on requests clients opened', card('First reply to clients').includes('2 d 3 h') && card('First reply to clients').includes('on 2 of 3 requests'), card('First reply to clients').slice(0, 300));
t.check('answered within the reply target', card('Answered within 24 h').includes('33%') && card('Answered within 24 h').includes('1 of 3'));
t.check('client sites: the average and the lowest', card('Client sites up').includes('99.50%') && card('Client sites up').includes(`lowest Shaky ${tag} 99.00%`) && card('Client sites up').includes('1 outage'), card('Client sites up').slice(0, 300));
t.check('client milestones on time and late', card('Milestones on time').includes('1 of 3') && card('Milestones on time').includes('2 late'));
t.check('the owed and overdue cards show unpaid invoices now', card('Overdue now').includes('US$300') || card('Overdue now').includes('$300'), card('Overdue now').slice(0, 300));
t.check('the month picker goes back and forward', r.html.includes('href="/team/kpis?month=2019-02"') && r.html.includes('href="/team/kpis?month=2019-04"'));
r = await admin.get('/team/kpis?month=2999-01');
t.check('a future month shows this month instead', r.status === 200 && un(r.html).includes('so far'));

// ---- staff only
const { s: client } = await inviteClient(base, admin, k1.id, `kpi-portal-${tag}`);
r = await client.get('/team/kpis');
t.check("clients can't open it", r.status >= 300 && r.status < 400 && !un(r.html).includes('Collected in'), String(r.status));

// ---- tidy up, so later tests (uptime checks, client counts) never see these
await sql`delete from monitors where id in (select id from monitors where client_id = any(${clientIds}))`;
await sql`delete from invoices where client_id = any(${clientIds})`;
await sql`delete from projects where id = ${op.id}`;
await sql`delete from users where id = ${su.id}`;
await sql`delete from clients where id = any(${clientIds})`;
if (oldSetting) await sql`update settings set value = ${oldSetting.value} where key = 'reply_within_hours'`;
else await sql`delete from settings where key = 'reply_within_hours'`;

await sql.end();
t.done();
