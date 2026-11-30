// Creates the first admin (or any staff admin) and prints a one-time link to set their password.
// Usage: npm run create-admin -- you@beamxsolutions.com "Your Name"
import postgres from 'postgres';
import { createHash, randomBytes } from 'node:crypto';
import { connect } from './env.mjs';

const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ').trim();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
  console.error('Usage: npm run create-admin -- you@beamxsolutions.com "Your Name"');
  process.exit(1);
}
const sql = connect(postgres);
const [existing] = await sql`select id, kind from users where lower(email) = ${email.toLowerCase()}`;
if (existing && existing.kind !== 'staff') { console.error('That email belongs to a client account.'); process.exit(1); }
const [user] = existing
  ? await sql`update users set role = 'admin', active = true where id = ${existing.id} returning id`
  : await sql`insert into users (email, name, kind, role) values (${email.toLowerCase()}, ${name}, 'staff', 'admin') returning id`;

const token = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(token).digest('hex');
await sql`insert into password_tokens (token_hash, user_id, purpose, expires_at)
          values (${hash}, ${user.id}, 'invite', now() + interval '3 days')`;
const site = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
console.log(`${name} is an admin. Open this link within 3 days to set the password:\n\n  ${site}/set-password?token=${token}\n`);
await sql.end();
