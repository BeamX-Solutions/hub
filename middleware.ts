import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, VIEW_AS_COOKIE, homeFor, readSession, readViewAs } from '@/lib/session';

// First gate: staff pages need a staff session, portal pages need a client session (or a staff member previewing the
// portal with "View as client"). This only checks cookie signatures; every page and action re-checks the account
// (lib/auth.ts).
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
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
  return NextResponse.next();
}

export const config = { matcher: ['/', '/team', '/team/:path*', '/portal', '/portal/:path*', '/account'] };
