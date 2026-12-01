import 'server-only';
import postgres from 'postgres';

declare global {
  // eslint-disable-next-line no-var
  var __hubSql: ReturnType<typeof postgres> | undefined;
}

export function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local.');
  if (!globalThis.__hubSql) {
    const local = /localhost|127\.0\.0\.1/.test(url);
    // Supabase's transaction pooler (port 6543) stalls when postgres.js sends several queries down one
    // connection at once (e.g. the dashboard's Promise.all), and the page hangs. Use the session pooler (5432).
    if (/pooler\.supabase\.com:6543\b/.test(url)) {
      console.warn('DATABASE_URL uses the Supabase transaction pooler (port 6543), which can make pages hang. Use the session pooler (port 5432).');
    }
    globalThis.__hubSql = postgres(url, {
      prepare: false, // keeps working behind any pooler; cheap for Hub's queries
      ssl: local ? false : 'require',
      // The local PGlite server (npm run db:local) can only handle one connection at a time.
      max: Number(process.env.DB_MAX_CONNECTIONS) || 5,
      idle_timeout: 20,
    });
  }
  return globalThis.__hubSql;
}
