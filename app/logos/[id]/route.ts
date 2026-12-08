import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { logoType } from '@/lib/logos';
import { getObject } from '@/lib/storage';

// A client's logo. Staff may see any; a client's users only their own company's. The URL carries ?v=<file> so the
// browser can keep it for a day and still pick up a new logo straight away.
export const dynamic = 'force-dynamic';

const notFound = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSession();
  if (!me) return notFound();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || (me.kind !== 'staff' && me.clientId !== id)) return notFound();
  const client = await getClient(id);
  if (!client?.logo_path) return notFound();

  const bytes = await getObject(client.logo_path).catch(() => null);
  const type = bytes && logoType(bytes);
  if (!bytes || !type) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
