// Loads .env.local into process.env for the scripts in this folder (Next.js does this itself for the app).
import { readFileSync, existsSync } from 'node:fs';

if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
}

export function connect(postgres) {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('DATABASE_URL is not set. Copy .env.example to .env.local.'); process.exit(1); }
  const local = /localhost|127\.0\.0\.1/.test(url);
  return postgres(url, { prepare: false, ssl: local ? false : 'require', max: 1 });
}
