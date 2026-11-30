import 'server-only';
import postgres from 'postgres';

declare global {
  // eslint-disable-next-line no-var
  var __relaySql: ReturnType<typeof postgres> | undefined;
}

export function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.');
  if (!globalThis.__relaySql) {
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalThis.__relaySql = postgres(url, {
      prepare: false, // required for Supabase's transaction pooler
      ssl: local ? false : 'require',
      // The local PGlite server (npm run db:local) can only handle one connection at a time.
      max: Number(process.env.DB_MAX_CONNECTIONS) || 5,
      idle_timeout: 20,
    });
  }
  return globalThis.__relaySql;
}
