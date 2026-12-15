import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getDocImage } from '@/lib/doc-images';
import { getObject } from '@/lib/storage';

// An image in a weekly report or wiki page. Staff only (clients never see either). The key is random and an image
// never changes, so the browser may keep it, but only for this signed-in person (private).
export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const me = await getSession();
  if (!me) return NextResponse.redirect(new URL('/login', req.url));
  const img = me.kind === 'staff' ? await getDocImage((await params).key) : null;
  if (!img) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const bytes = await getObject(img.storage_path);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': img.content_type,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
}
