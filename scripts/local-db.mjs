// A real Postgres for local development, with no install or Docker needed (PGlite, data kept in .local-db).
// Usage: npm run db:local   then set DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.LOCAL_DB_PORT ?? 5433);
const db = await PGlite.create('./.local-db');
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 });
await server.start();
console.log(`Local Postgres on postgres://postgres:postgres@127.0.0.1:${port}/postgres  (Ctrl+C to stop)`);
const stop = async () => { await server.stop(); await db.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
