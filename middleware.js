import { NextResponse } from 'next/server';
import { verifyAccessToken } from '@/lib/server/auth/jwt';
import { ACCESS_COOKIE } from '@/lib/shared/authCookies';
import { isSalesFloorRole } from '@/lib/shared/roles';

/**
 * Sales Floor is a phone lookup, not the admin console.
 * A valid session for that role may open /floor and the password screen only.
 */
function redirectTo(request, pathname, searchParams) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = '';
  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      url.searchParams.set(key, value);
    }
  }
  return NextResponse.redirect(url);
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const payload = token ? await verifyAccessToken(token) : null;
  const signedIn = Boolean(payload?.sub);
  const salesFloor = isSalesFloorRole(payload?.role);

  if (pathname === '/floor' || pathname.startsWith('/floor/')) {
    return NextResponse.next();
  }

  if (pathname.startsWith('/admin/login')) {
    if (signedIn && salesFloor) {
      return redirectTo(request, '/floor');
    }
    return NextResponse.next();
  }

  if (pathname.startsWith('/admin/change-password')) {
    return NextResponse.next();
  }

  if (pathname.startsWith('/admin')) {
    if (!signedIn) {
      return redirectTo(request, '/admin/login', { next: pathname });
    }
    if (salesFloor) {
      return redirectTo(request, '/floor');
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/floor', '/floor/:path*'],
};
