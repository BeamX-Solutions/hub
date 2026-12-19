import { NextResponse } from 'next/server';
import { recordErrorSafely } from '@/lib/errors';
import { importLensClient, lensClientSchema, lensSecret, LENS_MAX_BODY_BYTES, verifyLensSignature } from '@/lib/lens';
import { isLimited, recordAttempt } from '@/lib/ratelimit';

// BeamX Lens sends a won client here (see lib/lens.ts). No session: only the signature lets a request in.
export const dynamic = 'force-dynamic';

const LIMIT = { key: 'lens-import', max: 30 };

export async function POST(req: Request) {
  const secret = lensSecret();
  if (!secret) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  if (await isLimited([LIMIT], 1)) return NextResponse.json({ error: 'too_many' }, { status: 429 });
  await recordAttempt([LIMIT.key]);

  const body = await req.text();
  if (Buffer.byteLength(body, 'utf8') > LENS_MAX_BODY_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const ok = verifyLensSignature(body, req.headers.get('x-lens-timestamp'), req.headers.get('x-lens-signature'), secret, Math.floor(Date.now() / 1000));
  if (!ok) return NextResponse.json({ error: 'bad_signature' }, { status: 401 });

  let json: unknown;
  try { json = JSON.parse(body); } catch { return NextResponse.json({ error: 'invalid' }, { status: 422 }); }
  const parsed = lensClientSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 422 });

  try {
    const result = await importLensClient(parsed.data);
    return NextResponse.json(result, { status: result.outcome === 'created' ? 201 : 200 });
  } catch (e) {
    // The lens_user_id column is missing: db/schema.sql hasn't been applied to this database yet.
    if ((e as { code?: string }).code === '42703') return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    await recordErrorSafely({ source: 'server', name: (e as Error).name, message: `Lens client could not be imported: ${(e as Error).message}`, route: '/api/lens/clients', method: 'POST', stack: (e as Error).stack });
    return NextResponse.json({ error: 'server_error' }, { status: 500 });
  }
}
