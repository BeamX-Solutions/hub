// Loads settings for the scripts in this folder (Next.js does this itself for the app), in the same order as
// `npm run dev`: values already set in the shell first, then .env.development.local (local database, emails off),
// then .env.local. With --live (e.g. `npm run db:setup -- --live`) .env.development.local is skipped, so the live
// values in .env.local are used. connect() says which database it is about to use.
import { readFileSync, existsSync } from 'node:fs';

const live = process.argv.includes('--live');
if (live) process.argv.splice(process.argv.indexOf('--live'), 1);

for (const file of [...(live ? [] : ['.env.development.local']), '.env.local']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
}

export function connect(postgres) {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('DATABASE_URL is not set. Copy .env.example to .env.local.'); process.exit(1); }
  const local = /localhost|127\.0\.0\.1/.test(url);
  let host = 'unknown host';
  try { host = new URL(url).host; } catch {}
  console.log(local ? `Database: local (${host})` : `Database: ${host} (LIVE)`);
  return postgres(url, { prepare: false, ssl: local ? false : 'require', max: 1 });
}
