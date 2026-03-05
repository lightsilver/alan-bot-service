import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login', '/api/v1/auth/'];
const STATIC_PREFIXES = ['/_next/', '/favicon.ico'];

type AuthStatus = {
  valid: boolean;
  forceReset: boolean;
};

async function checkSessionStatus(request: NextRequest): Promise<AuthStatus> {
  try {
    const meRes = await fetch(new URL('/api/v1/auth/me', request.url), {
      method: 'GET',
      headers: {
        cookie: request.headers.get('cookie') ?? '',
      },
      cache: 'no-store',
    });

    if (!meRes.ok) {
      return { valid: false, forceReset: false };
    }

    const payload = (await meRes.json()) as {
      ok?: boolean;
      data?: {
        user?: {
          status?: 'active' | 'force_reset';
        };
      };
    };
    const status = payload.data?.user?.status;
    return {
      valid: status === 'active' || status === 'force_reset',
      forceReset: status === 'force_reset',
    };
  } catch {
    return { valid: false, forceReset: false };
  }
}

function clearAuthCookies(response: NextResponse): NextResponse {
  response.cookies.delete('alan_session');
  response.cookies.delete('alan_force_reset');
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = request.cookies.get('alan_session');
  const forceReset = request.cookies.get('alan_force_reset')?.value === '1';

  // Skip static assets
  if (STATIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // Skip public paths
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    // If visiting /login with an existing cookie, verify session first.
    // This avoids /login <-> /chat redirect loops caused by stale cookies.
    if (pathname === '/login' && session?.value) {
      const auth = await checkSessionStatus(request);
      if (auth.valid && !auth.forceReset && !forceReset) {
        return NextResponse.redirect(new URL('/chat', request.url));
      }
      if (!auth.valid) {
        return clearAuthCookies(NextResponse.next());
      }
    }
    return NextResponse.next();
  }

  // API routes: let them through — backend auth middleware handles 401
  if (pathname.startsWith('/api/')) {
    return NextResponse.next();
  }

  // Protected pages: check for session cookie
  if (!session?.value) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  // Fast-path for force-reset state from server hint cookie.
  if (forceReset) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Source of truth: server-side session status.
  const auth = await checkSessionStatus(request);
  if (!auth.valid) {
    return clearAuthCookies(NextResponse.redirect(new URL('/login', request.url)));
  }
  if (auth.forceReset) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
