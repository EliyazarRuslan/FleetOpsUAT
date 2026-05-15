import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth';
import type { Role } from '@/types/auth';

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/sso',
  '/api/auth/sso/callback',
  '/design-preview',
]);

// Server-side role enforcement — routes only accessible to specific roles
const ROLE_PROTECTED_PATHS: Record<string, Role[]> = {
  '/settings': ['super_admin'],
  '/analytics': ['super_admin', 'branch_manager', 'finance'],
  '/traffic': ['super_admin', 'branch_manager', 'traffic_controller'],
  '/workshop': ['super_admin', 'branch_manager', 'workshop_staff'],
  '/wash-jobs': ['super_admin', 'branch_manager', 'wash_vendor'],
  '/recoveries': ['super_admin', 'branch_manager', 'recovery_team'],
  '/accidents': ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team', 'cce'],
};

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) return true;
  if (pathname.startsWith('/_next/')) return true;
  if (pathname.startsWith('/favicon')) return true;
  if (pathname.match(/\.(svg|png|jpg|ico|css|js|woff2?)$/)) return true;
  // Mobile API surface uses bearer-token auth via mobile-auth.ts (verifyMobileToken),
  // not the fleetops_token cookie consumed here. Each route enforces its own auth,
  // including the public /auth/login and /auth/sso endpoints that mint the token.
  if (pathname.startsWith('/api/mobile/')) return true;
  // Runner public page (token-gated at client level via PIN) + short-URL redirect
  if (pathname.startsWith('/r/')) return true;
  if (pathname.startsWith('/j/')) return true;
  // Runner API routes that are cookie-gated (rt_<token>) or PIN-gated, not JWT-gated.
  //   /api/runner/link                → JWT-gated (CCE+ auth)
  //   /api/runner/tokens              → JWT-gated (CCE+ auth)
  //   /api/runner/submissions*        → JWT-gated (manager approval UI)
  //   /api/runner/submission-photos/* → JWT-gated (serve images to managers)
  //   everything else under /api/runner/* is cookie/PIN protected per-route.
  if (
    pathname.startsWith('/api/runner/') &&
    !pathname.endsWith('/link') &&
    !pathname.endsWith('/tokens') &&
    !pathname.endsWith('/revoke') &&
    !pathname.startsWith('/api/runner/submissions') &&
    !pathname.startsWith('/api/runner/submission-photos') &&
    !pathname.startsWith('/api/runner/breakdown-submissions')
  ) {
    return true;
  }
  return false;
}

function addSecurityHeaders(response: NextResponse): void {
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=()',
  );

  const isDev = process.env.NODE_ENV !== 'production';
  const scriptSrc = isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'";

  response.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self' ws://localhost:3002 http://localhost:3002 ws://10.10.0.213:3002 http://10.10.0.213:3002",
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  );

  if (!isDev) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload',
    );
  }
}

function checkRoleAccess(pathname: string, role: Role): boolean {
  for (const [path, allowedRoles] of Object.entries(ROLE_PROTECTED_PATHS)) {
    if (pathname === path || pathname.startsWith(`${path}/`)) {
      // Convert to Set once per matched path for O(1) lookup
      return new Set(allowedRoles).has(role);
    }
  }
  return true;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPath(pathname)) {
    const response = NextResponse.next();
    addSecurityHeaders(response);
    return response;
  }

  const token = request.cookies.get('fleetops_token')?.value;

  if (!token) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
      addSecurityHeaders(response);
      return response;
    }
    const loginUrl = new URL('/login', request.url);
    const response = NextResponse.redirect(loginUrl);
    addSecurityHeaders(response);
    return response;
  }

  const user = await verifyToken(token);
  if (!user) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Invalid or expired token' },
        { status: 401 },
      );
      addSecurityHeaders(response);
      return response;
    }
    const loginUrl = new URL('/login', request.url);
    const response = NextResponse.redirect(loginUrl);
    addSecurityHeaders(response);
    return response;
  }

  // Server-side role enforcement
  if (!checkRoleAccess(pathname, user.role)) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
      addSecurityHeaders(response);
      return response;
    }
    const homeUrl = new URL('/', request.url);
    const response = NextResponse.redirect(homeUrl);
    addSecurityHeaders(response);
    return response;
  }

  const response = NextResponse.next();
  addSecurityHeaders(response);
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - _next/static, _next/image (Next.js internals)
     * - favicon.ico
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
