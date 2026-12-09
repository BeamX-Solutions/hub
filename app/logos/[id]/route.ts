import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getClient } from '@/lib/clients';
import { backfillThumb, logoType } from '@/lib/logos';
import { getObject } from '@/lib/storage';

// A client's logo. Staff may see any; a client's users only their own company's. The URL carries ?v=<file>, which
// changes with every new logo, so the browser can keep it for good. Pages normally show the small copy in
// clients.logo_thumb instead; this makes that copy for logos uploaded before it existed.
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
  if (!client.logo_thumb) await backfillThumb(client.id, client.logo_path, bytes).catch((e) => console.error('logo thumbnail backfill failed', e));
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
