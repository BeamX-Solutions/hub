import { NextResponse } from 'next/server';
import { getAttachment, isImage } from '@/lib/attachments';
import { getSession } from '@/lib/auth';
import { readLocal, signedUrl } from '@/lib/storage';

// Opens an attachment. Staff may open any; a client only those on their own company's requests, never ones
// on internal notes. Production sends the browser to a storage link that expires after a minute.
export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getSession();
  if (!me) return NextResponse.redirect(new URL('/login', req.url));
  const id = Number((await params).id);
  const a = Number.isInteger(id) && id > 0 ? await getAttachment(id) : null;
  const allowed = a && (me.kind === 'staff' || (me.kind === 'client' && a.client_id === me.clientId && !a.internal));
  if (!a || !allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const inline = isImage(a.content_type) || a.content_type === 'application/pdf';
  const url = await signedUrl(a.storage_path, inline ? undefined : a.filename);
  if (url) return NextResponse.redirect(url, { headers: { 'Cache-Control': 'no-store' } });

  const bytes = await readLocal(a.storage_path);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': a.content_type,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${a.filename.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
