// Security headers and page basics: a Content-Security-Policy with a fresh nonce on every page (signed in or not),
// carried by every script Next.js writes, and no inline script without it; the sign-in gate unchanged now that the
// middleware runs everywhere; "Skip to content" on team and portal pages.
// Usage: node security-headers.mjs <base url> <set-password token for a new admin> <cron secret> <admin email>
import { browser, clientIds, inviteClient, makeChecker, signInStaff } from './_helpers.mjs';

const [base, token] = process.argv.slice(2);
const t = makeChecker();
const nonceOf = (csp) => csp?.match(/'nonce-([^']+)'/)?.[1];

// ---- signed out
let res = await fetch(`${base}/login`);
let html = await res.text();
let csp = res.headers.get('content-security-policy');
t.check('the login page has a Content-Security-Policy', !!csp && csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'") && csp.includes("base-uri 'self'") && csp.includes("form-action 'self'"), csp);
t.check('scripts need the nonce, with no unsafe-inline or eval in production', /script-src 'self' 'nonce-[^']+' 'strict-dynamic'(;|$)/.test(csp ?? ''), csp);
const nonce = nonceOf(csp);
const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
t.check('every script on the page carries that nonce', scripts.length > 0 && scripts.every((s) => s.includes(`nonce="${nonce}"`)), scripts.filter((s) => !s.includes(`nonce="${nonce}"`)).slice(0, 3).join(' '));
const again = nonceOf((await fetch(`${base}/login`)).headers.get('content-security-policy'));
t.check('the nonce is new on every request', !!again && again !== nonce);
t.check('the other headers are still there', res.headers.get('x-frame-options') === 'DENY' && res.headers.get('x-content-type-options') === 'nosniff');

res = await fetch(`${base}/team/tasks`, { redirect: 'manual' });
t.check('signed out, a team page still goes to sign in', res.status === 307 && res.headers.get('location')?.includes('/login?next=%2Fteam%2Ftasks'), `${res.status} ${res.headers.get('location')}`);
res = await fetch(`${base}/login`, { redirect: 'manual' });
t.check('the login page itself is not redirected', res.status === 200);
res = await fetch(`${base}/api/cron/uptime`);
t.check('API routes are left alone (no page policy, still need the secret)', res.status === 401 && !res.headers.get('content-security-policy'));

// ---- signed in
const staff = await signInStaff(base, token);
let r = await staff.get('/team');
t.check('team pages have "Skip to content" pointing at the main area', r.html.includes('<a href="#main" class="skip-link">Skip to content</a>') && /<main class="main" id="main" tabindex="-1"/.test(r.html));
const cookie = [...staff.jar].map(([k, v]) => `${k}=${v}`).join('; ');
res = await fetch(`${base}/team/calendar`, { headers: { cookie } });
csp = res.headers.get('content-security-policy');
html = await res.text();
t.check('a signed-in page has the policy and its scripts carry the nonce', !!nonceOf(csp) && [...html.matchAll(/<script\b[^>]*>/g)].every((m) => m[0].includes(`nonce="${nonceOf(csp)}"`)));
r = await staff.get('/portal');
t.check('staff on the portal still go back to the team side', r.status === 307 && r.loc === '/team', `${r.status} ${r.loc}`);

const [cid] = await clientIds(staff);
const client = (await inviteClient(base, staff, cid, 'headers')).s;
r = await client.get('/portal');
t.check('portal pages have "Skip to content" too', r.status === 200 && r.html.includes('class="skip-link"') && /<main class="portal-main" id="main" tabindex="-1"/.test(r.html));
r = await client.get('/team');
t.check('a client on the team side still goes to the portal', r.status === 307 && r.loc === '/portal', `${r.status} ${r.loc}`);
r = await browser(base).get('/');
t.check('signed out, / goes to sign in', r.status === 307 && r.loc?.endsWith('/login'), `${r.status} ${r.loc}`);

t.done();
