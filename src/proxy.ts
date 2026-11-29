import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { verifyToken } from '@/lib/auth';
import type { Role } from '@/types/auth';
import { rolesOf } from '@/types/auth';
import { matchedPublicHost, parsePublicHosts, publicHostDecision } from '@/lib/public-host';
import { canonicalExternalPublicHost } from '@/lib/sso-redirect';

// Roles that may only use the mobile app (/m) — blocked from the web dashboard.
const MOBILE_ONLY_ROLES = new Set<string>(['ccr', 'srt']);

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/sso',
  '/api/auth/sso/callback',
  '/design-preview',
  '/design-preview/ui',
  // Real-user speed beacon: phone/vendor pages have no session cookie and
  // sendBeacon cannot send a bearer header. Validated, size-capped,
  // rate-limited, log-only (src/app/api/vitals/route.ts).
  '/api/vitals',
]);

// Belt-and-braces role enforcement for the two system surfaces that are
// super_admin-only under every policy mode.
//
// The other five entries that used to live here (/analytics, /traffic,
// /workshop, /wash-jobs, /recoveries) moved to AccessGuard + the per-route API
// gates. Hardcoded Role literals here could never be satisfied by an
// admin-created custom role, nor by the new manager / asset / admin_team
// presets, so a granted module stayed unreachable. Page visibility is now
// policy-driven (fc_field_permissions → /api/me/nav → AccessGuard) and every
// API enforces its own gate server-side. See docs/access-control-redesign.md.
const ROLE_PROTECTED_PATHS: Record<string, Role[]> = {
  '/settings': ['super_admin'],
  '/data-load': ['super_admin'],
};

// Machine-to-machine feed for the Costing Portal: no session cookie exists on
// the caller. The exact path, GET only — the handler enforces its own
// integration key (verifyCostingFeedKey) and rejects staff cookies.
function isCostingFeedRequest(pathname: string, method: string): boolean {
  return method === 'GET' && pathname === '/api/integrations/costing-feed';
}

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) return true;
  if (pathname.startsWith('/_next/')) return true;
  if (pathname.startsWith('/favicon')) return true;
  if (pathname.match(/\.(svg|png|jpg|ico|css|js|woff2?|webmanifest)$/)) return true;
  // Runtime-uploaded video evidence (/uploads/**.mp4 → /api/media rewrite).
  // Mobile-web users hold no fleetops_token cookie, so the extension gate
  // has to admit video the way it admits jpg/png; URLs are unguessable UUIDs.
  if (pathname.match(/\.(mp4|mov|webm|3gp|m4v)$/i)) return true;
  // Mobile API surface uses bearer-token auth via mobile-auth.ts (verifyMobileToken),
  // not the fleetops_token cookie consumed here. Each route enforces its own auth,
  // including the public /auth/login and /auth/sso endpoints that mint the token.
  if (pathname.startsWith('/api/mobile/')) return true;
  // Mobile-web console pages. Guarded client-side by the mobile JWT held in
  // localStorage (sent as a bearer header to /api/mobile/*), NOT the web
  // fleetops_token cookie consumed here — so the cookie gate must not bounce
  // these to the web /login.
  if (pathname === '/m' || pathname.startsWith('/m/')) return true;
  // Runner public page (token-gated at client level via PIN) + short-URL redirect
  if (pathname.startsWith('/r/')) return true;
  if (pathname.startsWith('/j/')) return true;
  // Vendor portal (spec 2026-10-19): pages guard client-side via /api/vendor/auth/me;
  // /api/vendor/* enforces requireVendor() (vendor cookie, never fleetops_token).
  if (pathname === '/v' || pathname.startsWith('/v/')) return true;
  if (pathname.startsWith('/api/vendor/')) return true;
  // Legacy login-less quotation link (bug fix: previously bounced to /login).
  if (pathname.startsWith('/q/')) return true;
  if (/^\/api\/quotations\/portal\/[^/]+(\/submit)?$/.test(pathname)) return true;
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

/** Same-origin camera + location (mobile condition check); microphone and payment stay off. */
export const PERMISSIONS_POLICY = 'camera=(self), microphone=(), geolocation=(self), payment=()';

function addSecurityHeaders(response: NextResponse, nonce: string): void {
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Camera and location for our own pages only: the mobile condition check records
  // GPS and the in-app camera takes photos. `()` switched them off for every page,
  // so the browser refused before asking (every condition saved as GPS DENIED).
  response.headers.set(
    'Permissions-Policy',
    PERMISSIONS_POLICY,
  );

  const isDev = process.env.NODE_ENV !== 'production';
  const scriptSrc = isDev
    ? `script-src 'self' 'nonce-${nonce}' 'unsafe-eval'`
    : `script-src 'self' 'nonce-${nonce}'`;
  const configuredSocketUrl = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  const socketConnectSrc = configuredSocketUrl
    ? `${configuredSocketUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')} ${configuredSocketUrl}`
    : '';

  response.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      scriptSrc,
      isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
      // Static classes and nonced dynamic stylesheets replace style attributes.
      // Retain the development allowance for framework debugging overlays only.
      isDev ? "style-src-attr 'unsafe-inline'" : "style-src-attr 'none'",
      // OSM tiles = live-traffic basemap · amazonaws / data.gov.sg = camera snapshots
      "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://tile.openstreetmap.org https://*.basemaps.cartocdn.com https://dm-traffic-camera-itsc.s3.ap-southeast-1.amazonaws.com https://*.data.gov.sg",
      "font-src 'self'",
      [
        "connect-src 'self'",
        socketConnectSrc,
        'wss://fleetopsuat.goldbell.com.sg:4010',
        'https://fleetopsuat.goldbell.com.sg:4010',
        'wss://10.88.0.69:4010',
        'https://10.88.0.69:4010',
        'ws://localhost:3002',
        'http://localhost:3002',
        'ws://10.10.0.213:3002',
        'http://10.10.0.213:3002',
      ].filter(Boolean).join(' '),
      "frame-src 'none'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  );

  if (!isDev) {
    response.headers.set(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload',
    );
  }
}

function isVendorSurface(pathname: string): boolean {
  return pathname === '/v' || pathname.startsWith('/v/') || pathname.startsWith('/api/vendor/');
}

function addVendorSurfaceHeaders(response: NextResponse, pathname: string): void {
  if (!isVendorSurface(pathname)) return;
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  response.headers.set('X-Frame-Options', 'DENY');
  if (pathname.startsWith('/api/vendor/')) {
    response.headers.set('Cache-Control', 'no-store');
  }
}

function checkRoleAccess(pathname: string, roles: Role[]): boolean {
  for (const [path, allowedRoles] of Object.entries(ROLE_PROTECTED_PATHS)) {
    if (pathname === path || pathname.startsWith(`${path}/`)) {
      const allowed = new Set(allowedRoles);
      // Union — any of the user's roles grants access.
      return roles.some((r) => allowed.has(r));
    }
  }
  return true;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Never trust client-supplied nonce/CSP headers. Forward the generated policy
  // so Next applies this nonce to its runtime and hydration scripts.
  const nonce = randomBytes(32).toString('base64');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  const policyCarrier = NextResponse.next();
  addSecurityHeaders(policyCarrier, nonce);
  requestHeaders.set('Content-Security-Policy', policyCarrier.headers.get('Content-Security-Policy')!);
  const next = () => NextResponse.next({ request: { headers: requestHeaders } });

  // Public mobile edge (Entra Application Proxy / DMZ): the public hostname
  // serves only the mobile console + its APIs. Everything else is 404 here,
  // before any cookie logic runs. LAN hostnames skip this block entirely.
  const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
  const publicHost = matchedPublicHost(request.headers, publicHosts);
  if (publicHost) {
    const decision = publicHostDecision(pathname);
    if (decision === 'redirect-to-m') {
      // Prefer the external public hostname: App Proxy rewrites Host to the
      // internal alias (fleetops-mobile.internal), which phones cannot open.
      const redirectHost = canonicalExternalPublicHost() || publicHost;
      const response = NextResponse.redirect(`https://${redirectHost}/m`);
      addSecurityHeaders(response, nonce);
      return response;
    }
    if (decision === 'deny') {
      const response = pathname.startsWith('/api/')
        ? NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
        : new NextResponse(null, { status: 404 });
      addSecurityHeaders(response, nonce);
      return response;
    }
  }

  if (isPublicPath(pathname) || isCostingFeedRequest(pathname, request.method)) {
    const response = next();
    addSecurityHeaders(response, nonce);
    addVendorSurfaceHeaders(response, pathname);
    return response;
  }

  const token = request.cookies.get('fleetops_token')?.value;

  if (!token) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
      addSecurityHeaders(response, nonce);
      return response;
    }
    const loginUrl = new URL('/login', request.url);
    const response = NextResponse.redirect(loginUrl);
    addSecurityHeaders(response, nonce);
    return response;
  }

  const user = await verifyToken(token);
  if (!user) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Invalid or expired token' },
        { status: 401 },
      );
      addSecurityHeaders(response, nonce);
      return response;
    }
    const loginUrl = new URL('/login', request.url);
    const response = NextResponse.redirect(loginUrl);
    addSecurityHeaders(response, nonce);
    return response;
  }

  const heldRoles = rolesOf(user);

  // Mobile-only roles (CCR / SRT) may use the mobile app + its API only, never
  // the web dashboard. A user is mobile-only when EVERY role they hold is a
  // mobile-only role — having any dashboard role keeps dashboard access.
  // [].every(...) is true in JS — an empty roles claim must not lock the
  // dashboard (that was surfacing as "Mobile-only account" on /api/traffic).
  if (heldRoles.length > 0 && heldRoles.every((r) => MOBILE_ONLY_ROLES.has(r))) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Mobile-only account' },
        { status: 403 },
      );
      addSecurityHeaders(response, nonce);
      return response;
    }
    const mobileUrl = new URL('/m', request.url);
    const response = NextResponse.redirect(mobileUrl);
    addSecurityHeaders(response, nonce);
    return response;
  }

  // Server-side role enforcement
  if (!checkRoleAccess(pathname, heldRoles)) {
    if (pathname.startsWith('/api/')) {
      const response = NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
      addSecurityHeaders(response, nonce);
      return response;
    }
    const homeUrl = new URL('/', request.url);
    const response = NextResponse.redirect(homeUrl);
    addSecurityHeaders(response, nonce);
    return response;
  }

  const response = next();
  addSecurityHeaders(response, nonce);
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
