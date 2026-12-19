// End-to-end tests. Starts a throwaway in-memory Postgres (PGlite), applies db/schema.sql, starts the built app with
// emails and file storage switched off, starts a fake website for the uptime tests, then runs every tests/e2e/*.mjs
// file. Each test gets a fresh admin. Nothing touches .local-db, Supabase or Resend.
// Usage: npx next build && npm run test:e2e            (or: npm run test:e2e -- wiki uptime   to run some)
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const DB_PORT = 5544, APP_PORT = 3300, SITE_PORT = 3299;
const base = `http://localhost:${APP_PORT}`;
const only = process.argv.slice(2);

if (!existsSync(path.join(root, '.next', 'BUILD_ID'))) {
  console.error('No production build found. Run `npx next build` first.');
  process.exit(1);
}

// ---- database
const db = await PGlite.create();
await db.exec(readFileSync(path.join(root, 'db', 'schema.sql'), 'utf8'));
// Two clients with a project each: most tests need clients to work with.
for (const name of ['Acme Bakery', 'Zed Logistics']) {
  const { rows: [c] } = await db.query('insert into clients (name) values ($1) returning id', [name]);
  await db.query('insert into projects (client_id, name) values ($1, $2)', [c.id, 'Website']);
}
const server = new PGLiteSocketServer({ db, port: DB_PORT, host: '127.0.0.1', maxConnections: 20 });
await server.start();

async function newAdmin(label) {
  const email = `${label}-${randomBytes(3).toString('hex')}@example.test`;
  const { rows: [u] } = await db.query(`insert into users (email, name, kind, role) values ($1, $2, 'staff', 'admin') returning id`, [email, `Test ${label}`]);
  const token = randomBytes(32).toString('base64url');
  await db.query(`insert into password_tokens (token_hash, user_id, purpose, expires_at) values ($1, $2, 'invite', now() + interval '1 day')`,
    [createHash('sha256').update(token).digest('hex'), u.id]);
  return { email, token };
}

// ---- fake client website for the uptime tests: /set?mode=up|down|nokw switches what /site returns
// It also plays Resend's API for the email-reply tests: POST /resend/put stores a received email (JSON
// { id, email, files: { [attachmentId]: base64 } }), which the app then fetches like the real thing.
let mode = 'up';
const received = new Map();
let claudeNext = null, claudeLast = null;
let appLog = '';
const calendars = new Map();
const site = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/set') { mode = u.searchParams.get('mode') ?? 'up'; res.end(mode); return; }
  // The app's log so far, so tests can check the emails it would have sent ("[email skipped: …]" lines).
  if (u.pathname === '/applog') { res.end(appLog); return; }
  // Calendar files for the calendar-sync tests: PUT /ics/<name> stores one, DELETE removes it, GET serves it (404 if none).
  if (u.pathname.startsWith('/ics/')) {
    const name = u.pathname.slice(5);
    if (req.method === 'PUT') { let body = ''; for await (const c of req) body += c; calendars.set(name, body); res.end('ok'); return; }
    if (req.method === 'DELETE') { calendars.delete(name); res.end('ok'); return; }
    if (!calendars.has(name)) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' }); res.end(calendars.get(name)); return;
  }
  if (u.pathname.startsWith('/resend/')) {
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/resend/put' && req.method === 'POST') {
      let body = ''; for await (const c of req) body += c;
      const { id, email, files = {} } = JSON.parse(body);
      received.set(id, { email, files });
      return json(200, { ok: true });
    }
    if (req.headers.authorization !== 'Bearer e2e-receiving-key' && !u.pathname.startsWith('/resend/download/')) return json(401, { message: 'bad key' });
    let m = u.pathname.match(/^\/resend\/emails\/receiving\/([^/]+)$/);
    if (m) return received.has(m[1]) ? json(200, { object: 'email', id: m[1], ...received.get(m[1]).email }) : json(404, { message: 'not found' });
    m = u.pathname.match(/^\/resend\/emails\/receiving\/([^/]+)\/attachments\/([^/]+)$/);
    if (m) return json(200, { object: 'attachment', id: m[2], download_url: `http://127.0.0.1:${SITE_PORT}/resend/download/${m[1]}/${m[2]}` });
    m = u.pathname.match(/^\/resend\/download\/([^/]+)\/([^/]+)$/);
    const b64 = m && received.get(m[1])?.files[m[2]];
    if (b64) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(Buffer.from(b64, 'base64')); return; }
    return json(404, { message: 'not found' });
  }
  // It also plays the Claude API for the weekly-report tests: POST /anthropic/next sets the next answer
  // ({ status, json } for an error, or { text } for a reply), GET /anthropic/last returns the last request the app sent.
  if (u.pathname.startsWith('/anthropic/')) {
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    let body = ''; for await (const c of req) body += c;
    if (u.pathname === '/anthropic/next') { claudeNext = JSON.parse(body); return json(200, { ok: true }); }
    if (u.pathname === '/anthropic/last') return json(200, claudeLast ?? {});
    if (u.pathname === '/anthropic/v1/messages' && req.method === 'POST') {
      if (req.headers['x-api-key'] !== 'e2e-anthropic-key' && req.headers.authorization !== 'Bearer e2e-anthropic-key') return json(401, { type: 'error', error: { type: 'authentication_error', message: 'bad key' } });
      claudeLast = { headers: { beta: req.headers['anthropic-beta'] ?? '' }, body: JSON.parse(body) };
      const next = claudeNext ?? { text: '{"suggestions":[]}' };
      claudeNext = null;
      if (next.status) return json(next.status, next.json ?? { type: 'error', error: { type: 'invalid_request_error', message: 'test error' } });
      return json(200, { id: 'msg_e2e', type: 'message', role: 'assistant', model: claudeLast.body.model, content: [{ type: 'text', text: next.text }],
        stop_reason: next.stop_reason ?? 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } });
    }
    return json(404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });
  }
  if (mode === 'down') { res.writeHead(503); res.end('Service unavailable'); return; }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(mode === 'nokw' ? '<h1>Database error</h1>' : '<h1>Welcome to Acme Ltd</h1>');
}).listen(SITE_PORT, '127.0.0.1');

// ---- the app. Empty values (not missing ones) stop Next.js filling them in from .env.local.
const cronSecret = randomBytes(24).toString('base64url');
const webhookSecret = `whsec_${randomBytes(24).toString('base64')}`;
const inboundDomain = 'reply.hub.example.test';
const lensSecret = randomBytes(32).toString('base64url');
const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`,
  DB_MAX_CONNECTIONS: '1',
  SITE_URL: base,
  SESSION_SECRET: randomBytes(48).toString('base64'),
  // Email replies on, with Resend's API played by the fake website (sending stays off: no RESEND_API_KEY).
  INBOUND_EMAIL_DOMAIN: inboundDomain, RESEND_WEBHOOK_SECRET: webhookSecret,
  RESEND_RECEIVING_KEY: 'e2e-receiving-key', RESEND_API_BASE: `http://127.0.0.1:${SITE_PORT}/resend`,
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  CRON_SECRET: cronSecret,
  LENS_SHARED_SECRET: lensSecret,
  RESEND_API_KEY: '', TEAM_ALERT_EMAILS: '',
  // Test admins are @example.test, so their emails come from their own address; client users are tested elsewhere.
  EMAIL_FROM: 'Hub <hub@example.test>',
  SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
  UPTIME_TEST_HOST: `127.0.0.1:${SITE_PORT}`,
  CALENDAR_TEST_HOST: `127.0.0.1:${SITE_PORT}`,
  // Weekly-report suggestions on, with the Claude API played by the fake website.
  ANTHROPIC_API_KEY: 'e2e-anthropic-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${SITE_PORT}/anthropic`,
  HUB_E2E: '1',
};
const app = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(APP_PORT)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.on('data', (d) => { appLog += d; });
app.stderr.on('data', (d) => { appLog += d; });

const stopAll = async (code) => {
  app.kill();
  site.close();
  await server.stop().catch(() => {});
  await db.close().catch(() => {});
  process.exit(code);
};

for (let i = 0; ; i++) {
  try { if ((await fetch(`${base}/login`)).ok) break; } catch {}
  if (i > 90 || app.exitCode != null) { console.error(`The app did not start.\n${appLog.slice(-3000)}`); await stopAll(1); }
  await new Promise((r) => setTimeout(r, 1000));
}

// ---- run the tests one at a time
const dir = path.join(root, 'tests', 'e2e');
const files = readdirSync(dir).filter((f) => f.endsWith('.mjs') && !f.startsWith('_') && (!only.length || only.some((o) => f.includes(o)))).sort();
const results = [];
for (const f of files) {
  const admin = await newAdmin(f.replace(/\.mjs$/, ''));
  const started = Date.now();
  const out = await new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(dir, f), base, admin.token, cronSecret, admin.email],
      { cwd: root, env: { ...process.env, E2E_FAKE_SITE: `http://127.0.0.1:${SITE_PORT}`, E2E_DATABASE_URL: env.DATABASE_URL,
        E2E_SESSION_SECRET: env.SESSION_SECRET, E2E_WEBHOOK_SECRET: webhookSecret, E2E_INBOUND_DOMAIN: inboundDomain, E2E_LENS_SECRET: lensSecret }, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    const timer = setTimeout(() => { p.kill(); text += '\nTIMED OUT after 5 minutes'; }, 300_000);
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, text }); });
  });
  const failed = out.text.split('\n').filter((l) => /^FAIL|Error|TIMED OUT/.test(l));
  const summary = out.text.match(/(\d+) passed, (\d+) failed/);
  const ok = out.code === 0;
  results.push({ f, ok, summary: summary ? summary[0] : (out.text.match(/all (portal )?pages ok/)?.[0] ?? '') });
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${f.padEnd(22)} ${results.at(-1).summary}  (${Math.round((Date.now() - started) / 1000)}s)`);
  if (!ok) console.log((failed.length ? failed : out.text.split('\n').slice(-15)).map((l) => `        ${l}`).join('\n'));
}

const bad = results.filter((r) => !r.ok);
// No email may have been sent: every email must have been skipped.
const sentMail = /email failed|resend/i.test(appLog) && !/email skipped/.test(appLog);
console.log(`\n${results.length - bad.length} of ${results.length} test files passed.${sentMail ? ' WARNING: the app log mentions Resend.' : ''}`);
if (bad.length && process.env.E2E_SHOW_APP_LOG) console.log(appLog.slice(-5000));
await stopAll(bad.length ? 1 : 0);
