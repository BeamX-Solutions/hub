// Applies db/schema.sql to DATABASE_URL. Safe to run more than once.  Usage: npm run db:setup
import postgres from 'postgres';
import { readFileSync } from 'node:fs';
import { connect } from './env.mjs';

const sql = connect(postgres);
await sql.unsafe(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const [{ count }] = await sql`select count(*)::int as count from users`;
console.log(`Schema applied. ${count} user account(s).`);
if (count === 0) console.log('Next: npm run create-admin -- you@beamxsolutions.com "Your Name"');
await sql.end();
