import { NextResponse } from 'next/server';

// Only for the end-to-end tests (scripts/test-e2e.mjs sets HUB_E2E=1): throws, so error tracking can be checked.
// Everywhere else it doesn't exist.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (process.env.HUB_E2E !== '1') return new NextResponse('Not found', { status: 404 });
  const id = new URL(req.url).searchParams.get('id') ?? 'x';
  throw new Error(`E2E test error ${id.replace(/[^\w-]/g, '').slice(0, 20)}`);
}
