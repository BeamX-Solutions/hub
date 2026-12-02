import { NextResponse } from 'next/server';
import { recordErrorSafely } from '@/lib/errors';
import { emailRepliesOn, handleInboundEmail, verifyWebhook } from '@/lib/replies';

// Resend calls this when an email arrives for INBOUND_EMAIL_DOMAIN (event "email.received"). Signed with
// RESEND_WEBHOOK_SECRET; anything unsigned is refused. See lib/replies.ts for what happens to the email.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!emailRepliesOn()) return NextResponse.json({ error: 'Email replies are not switched on' }, { status: 404 });
  const body = await req.text();
  if (body.length > 1_000_000 || !verifyWebhook(body, req.headers)) return NextResponse.json({ error: 'Bad signature' }, { status: 401 });
  let event: { type?: string; data?: { email_id?: string; from?: string } };
  try { event = JSON.parse(body); } catch { return NextResponse.json({ error: 'Not JSON' }, { status: 400 }); }
  if (event.type !== 'email.received' || !event.data?.email_id) return NextResponse.json({ ok: true, ignored: event.type ?? 'unknown' });
  try {
    const result = await handleInboundEmail(event.data as Parameters<typeof handleInboundEmail>[0]);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    // Resend retries failed deliveries, so a temporary problem (e.g. fetching the email) sorts itself out.
    await recordErrorSafely({ source: 'server', name: (e as Error).name, message: `Email reply could not be processed: ${(e as Error).message}`, route: '/api/inbound-email', method: 'POST', stack: (e as Error).stack });
    return NextResponse.json({ error: 'Could not process the email; Resend will retry' }, { status: 500 });
  }
}
