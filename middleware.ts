import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, VIEW_AS_COOKIE, homeFor, readSession, readViewAs } from '@/lib/session';

// Runs on every page (not API routes, files or static assets):
// 1. A Content-Security-Policy with a fresh nonce per request. Next.js reads the nonce from the request's CSP header
//    and puts it on its own scripts, so only those run: an injected <script> or inline handler is refused.
// 2. The first gate: staff pages need a staff session, portal pages need a client session (or a staff member
//    previewing the portal with "View as client"). This only checks cookie signatures; every page and action
//    re-checks the account (lib/auth.ts).

function contentSecurityPolicy(nonce: string): string {
  let storage = '';
  try { storage = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : ''; } catch { /* not set or not a URL */ }
  return [
    "default-src 'self'",
    // 'strict-dynamic' lets the nonce'd scripts load Next's other chunks. Next's dev server also needs eval.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === 'production' ? '' : " 'unsafe-eval'"}`,
    // React style={{…}} attributes are inline styles.
    "style-src 'self' 'unsafe-inline'",
    // Attachment images redirect to signed Supabase Storage links; the 2FA QR code is an inline SVG.
    `img-src 'self' data: blob:${storage ? ` ${storage}` : ''}`,
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

const gated = (path: string) => path === '/' || path === '/account' || path === '/team' || path.startsWith('/team/') || path === '/portal' || path.startsWith('/portal/');

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (gated(path)) {
    const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
    if (!session) {
      const url = req.nextUrl.clone();
      url.pathname = '/login';
      url.search = path === '/' ? '' : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
      return NextResponse.redirect(url);
    }
    const portal = path === '/portal' || path.startsWith('/portal/');
    const previewing = portal && session.kind === 'staff'
      && (await readViewAs(req.cookies.get(VIEW_AS_COOKIE)?.value))?.uid === session.uid;
    const wrongSide = (path.startsWith('/team') && session.kind !== 'staff') || (portal && session.kind !== 'client' && !previewing);
    if (path === '/' || wrongSide) {
      const url = req.nextUrl.clone();
      url.pathname = homeFor(session.kind);
      url.search = '';
      return NextResponse.redirect(url);
    }
  }
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

// Every page; not API routes (/api/…), attachment downloads (/files/…), Next's assets or files with an extension.
export const config = { matcher: ['/((?!api/|files/|_next/static|_next/image|favicon\\.ico|.*\\.[a-z0-9]+$).*)'] };
