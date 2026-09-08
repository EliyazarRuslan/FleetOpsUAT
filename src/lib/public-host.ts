/**
 * Public mobile edge gating.
 *
 * When FleetOps is published to the internet (Entra Application Proxy in
 * passthrough mode, or a DMZ reverse proxy) the public hostname must serve
 * ONLY the mobile console and the endpoints it calls. Dashboard pages, every
 * other /api/**, settings, runner/quotation surfaces are 404 on that hostname,
 * so the app-level surface matches what is actually meant to be exposed.
 * LAN / VPN hostnames are untouched.
 *
 * Hostnames come from MOBILE_PUBLIC_HOSTS (comma-separated, no scheme/port).
 * Empty → gating disabled (dev, UAT-on-LAN). Matched against the first
 * X-Forwarded-Host hop, then Host — Application Proxy may rewrite Host to the
 * internal URL, so list that internal alias too (docs/deploy/entra-app-proxy.md,
 * added later in this plan).
 */

export type PublicHostDecision = 'allow' | 'redirect-to-m' | 'deny';

const STATIC_EXT = /\.(svg|png|jpg|jpeg|ico|css|js|woff2?|webmanifest|map)$/i;
// Runtime-uploaded video evidence (/uploads/**.mp4 → /api/media rewrite).
const MEDIA_EXT = /\.(mp4|mov|webm|3gp|m4v)$/i;

/** Exact paths the mobile console calls outside /m and /api/mobile. */
const EXACT_ALLOW = new Set([
  '/api/auth/login', // /m/login posts here (users table), then bridges via /api/mobile/auth/from-web
  '/api/auth/logout',
  '/api/auth/sso',
  '/api/auth/sso/callback',
  '/api/fleet/vehicle-lookup',
  '/api/lta-inspections',
  '/sw.js',
  '/sw-replay.js',
  '/manifest.webmanifest',
]);

const PREFIX_ALLOW = [
  '/m/',
  '/api/mobile/',
  '/api/lta-inspections/',
  '/uploads/',
  '/api/media/',
  '/_next/',
  '/favicon',
];

/**
 * Denied even though it sits under an allowed prefix: the archived Kotlin app's
 * password endpoint (mobile_users.password_hash). The web console never calls
 * it, so on the internet it is only a second credential-guessing surface.
 */
const DENY_UNDER_ALLOWED_PREFIX = new Set(['/api/mobile/auth/login']);

export function parsePublicHosts(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Hostname the client asked for: first X-Forwarded-Host hop, else Host; port stripped, lowercased. */
export function requestHost(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-host');
  const raw = (forwarded ? forwarded.split(',')[0] : headers.get('host')) ?? '';
  return raw.trim().toLowerCase().replace(/:\d+$/, '');
}

export function isPublicMobileHost(headers: Headers, publicHosts: Set<string>): boolean {
  if (publicHosts.size === 0) return false;
  return publicHosts.has(requestHost(headers));
}

export function publicHostDecision(pathname: string): PublicHostDecision {
  if (pathname === '/') return 'redirect-to-m';
  if (DENY_UNDER_ALLOWED_PREFIX.has(pathname)) return 'deny';
  if (pathname === '/m') return 'allow';
  if (EXACT_ALLOW.has(pathname)) return 'allow';
  if (PREFIX_ALLOW.some((prefix) => pathname.startsWith(prefix))) return 'allow';
  if (STATIC_EXT.test(pathname) || MEDIA_EXT.test(pathname)) return 'allow';
  return 'deny';
}
