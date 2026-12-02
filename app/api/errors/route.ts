import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { recordErrorSafely } from '@/lib/errors';
import { isLimited, recordAttempt } from '@/lib/ratelimit';

// Browser-side errors, sent by app/error.tsx. Server errors are already recorded by instrumentation.ts.
// Only signed-in people can report, at most 30 times an hour each, so this can't be used to flood the table.
export async function POST(req: Request) {
  const me = await getSession();
  if (!me) return new NextResponse(null, { status: 204 });
  const key = `browser-error:${me.id}`;
  if (await isLimited([{ key, max: 30 }], 60)) return new NextResponse(null, { status: 204 });
  await recordAttempt([key]);
  const body = await req.json().catch(() => null) as { message?: unknown; stack?: unknown; path?: unknown } | null;
  const text = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : null);
  const path = text(body?.path, 200);
  await recordErrorSafely({
    source: 'browser', name: 'BrowserError', message: text(body?.message, 500) ?? 'Unknown browser error',
    stack: text(body?.stack, 4000), route: path ? path.replace(/\/\d+(?=\/|$)/g, '/[id]').replace(/\?.*$/, '') : null,
  });
  return new NextResponse(null, { status: 204 });
}
