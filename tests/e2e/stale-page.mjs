// A page opened before a deploy submits a form with an action id the new build doesn't know. With JavaScript, the
// server must answer with the header the browser checks, so the form's error reaches app/error.tsx, which recognises
// it and reloads the page instead of showing "Something went wrong". The reload needs JavaScript, which these tests
// don't run, so check that part in a browser.
// Usage: node stale-page.mjs <base url>
import { makeChecker } from './_helpers.mjs';

const [base] = process.argv.slice(2);
const t = makeChecker();

const fd = new FormData();
fd.set('email', 'someone@example.test');
fd.set('password', 'not used');
const r = await fetch(`${base}/login`, {
  method: 'POST', body: fd, redirect: 'manual',
  headers: { 'next-action': '7f' + 'ab'.repeat(20), accept: 'text/x-component' },
});
await r.text();
t.check('an unknown action is answered with the not-found header', r.headers.get('x-nextjs-action-not-found') === '1',
  `status ${r.status}, header ${r.headers.get('x-nextjs-action-not-found')}`);

const page = await fetch(`${base}/login`);
const html = await page.text();
t.check('the sign-in page still loads', page.status === 200 && html.includes('Sign in'), `status ${page.status}`);

// Ends by itself rather than through t.done(): exiting at once right after these requests trips a libuv assertion
// in Node on Windows.
console.log(`\n${t.pass} passed, ${t.fail} failed`);
process.exitCode = t.fail ? 1 : 0;
