// Turns off two-step sign-in for one person and signs them out, for when nobody else can do it in the app
// (e.g. the only admin lost their phone and their recovery codes). They set it up again at their next sign-in.
// Usage: npm run reset-2fa -- someone@beamxsolutions.com
import postgres from 'postgres';
import { connect } from './env.mjs';

const email = process.argv[2];
if (!email) { console.error('Usage: npm run reset-2fa -- someone@beamxsolutions.com'); process.exit(1); }
const sql = connect(postgres);
const [user] = await sql`select id, name from users where lower(email) = ${email.toLowerCase()}`;
if (!user) { console.error(`No account for ${email}.`); process.exit(1); }
await sql`
  with old as (delete from recovery_codes where user_id = ${user.id})
  update users set totp_secret = null, totp_enabled_at = null, totp_last_step = null, totp_failures = 0,
                   totp_locked_until = null, session_epoch = session_epoch + 1
  where id = ${user.id}`;
console.log(`Two-step sign-in reset for ${user.name}. They will set it up again when they next sign in.`);
await sql.end();
