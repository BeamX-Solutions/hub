// Next.js calls onRequestError for every uncaught error while rendering a page, running a server action or a route
// handler. It is recorded in Hub (lib/errors.ts), and admins get an email. Middleware runs on the edge runtime,
// which can't reach the database, so only Node.js errors are recorded. The import must stay inside the
// NEXT_RUNTIME check so the edge build leaves it out.
import type { Instrumentation } from 'next';

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const e = err as Error & { digest?: string };
    if (typeof e?.digest === 'string' && /^(NEXT_|DYNAMIC_SERVER_USAGE)/.test(e.digest)) return; // redirects and notFound
    const { recordErrorSafely } = await import('./lib/errors');
    await recordErrorSafely({
      source: 'server', name: e?.name, message: e?.message ?? String(err), route: context.routePath,
      method: request.method, digest: e?.digest, stack: e?.stack,
    });
  }
};
