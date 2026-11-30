import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, homeFor, readSession } from '@/lib/session';

// First gate: staff pages need a staff session, portal pages need a client session.
// This only checks the cookie's signature; every page and action re-checks the account (lib/auth.ts).
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);

  if (!session) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = path === '/' ? '' : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  const wrongSide = (path.startsWith('/team') && session.kind !== 'staff') || (path.startsWith('/portal') && session.kind !== 'client');
  if (path === '/' || wrongSide) {
    const url = req.nextUrl.clone();
    url.pathname = homeFor(session.kind);
    url.search = '';
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/', '/team', '/team/:path*', '/portal', '/portal/:path*', '/account'] };
