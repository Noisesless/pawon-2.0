import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const userAgent = request.headers.get('user-agent') || '';
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);

  // 1. Skip middleware for static assets, internal Next.js paths, API, and single-route portals/pages
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/static') ||
    pathname.startsWith('/manual') ||
    pathname.startsWith('/info') ||
    pathname.includes('.') // Catch files with extensions
  ) {
    return NextResponse.next();
  }

  // Portal operasional tidak di-rewrite ke /mobile/*, cukup tandai x-hide-footer agar bebas footer desktop di HP
  if (
    pathname.startsWith('/studio') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/lapak') ||
    pathname.startsWith('/kurir')
  ) {
    const portalHeaders = new Headers(request.headers);
    portalHeaders.set('x-hide-footer', 'true');
    return NextResponse.next({
      request: { headers: portalHeaders },
    });
  }

  // 2. Prepare request headers to pass device type to server components
  const requestHeaders = new Headers(request.headers);
  if (isMobile) {
    requestHeaders.set('x-is-mobile', 'true');
  }

  // 3. Handle Mobile Rewrites
  if (isMobile && !pathname.startsWith('/mobile')) {
    const url = request.nextUrl.clone();
    url.pathname = `/mobile${pathname}`;
    return NextResponse.rewrite(url, {
      request: {
        headers: requestHeaders,
      },
    });
  }

  // 4. Fallback: Just pass headers to desktop version
  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: '/((?!_next/static|_next/image|favicon.ico).*)',
};
