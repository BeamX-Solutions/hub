// The board's Done column: finished tasks show for 14 days, "Show older" goes back 90, and the choice survives the
// board's filters.
// Usage: node done-column.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import postgres from 'postgres';
import { makeChecker, signInStaff, un } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const sql = postgres(process.env.E2E_DATABASE_URL, { max: 1, prepare: false });
const t = makeChecker();
const tag = Date.now().toString(36);

const admin = await signInStaff(base, token);
const done = (title, daysAgo) => sql`insert into tasks (title, status, completed_at) values (${title}, 'done', now() - make_interval(days => ${daysAgo}))`;
await done(`Recent ${tag}`, 3);
await done(`Last month ${tag}`, 30);
await done(`Long ago ${tag}`, 200);

let r = await admin.get('/team/tasks');
let html = un(r.html);
t.check('the board shows tasks finished in the last 14 days', html.includes(`Recent ${tag}`) && !html.includes(`Last month ${tag}`));
t.check('the Done column says so and offers older ones', html.includes('Finished in the last 14 days') && r.html.includes('href="/team/tasks?done=90"'));

r = await admin.get('/team/tasks?done=90');
html = un(r.html);
t.check('"Show older" goes back 90 days', html.includes(`Recent ${tag}`) && html.includes(`Last month ${tag}`) && !html.includes(`Long ago ${tag}`));
t.check('and links back to 14 days', html.includes('Finished in the last 90 days') && r.html.includes('href="/team/tasks"'));

r = await admin.get('/team/tasks?client=internal&done=90');
t.check('the filters keep the choice', /<input[^>]*name="done"[^>]*value="90"/.test(r.html) && r.html.includes('href="/team/tasks?client=internal"'));
t.check('an unknown value falls back to 14 days', !un((await admin.get('/team/tasks?done=9999')).html).includes(`Last month ${tag}`));

await sql.end();
t.done();
