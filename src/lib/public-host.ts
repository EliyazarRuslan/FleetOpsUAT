/**
 * Public mobile edge gating.
 *
 * When FleetOps is published to the internet (Entra Application Proxy in
 * passthrough mode, or a DMZ reverse proxy) the public hostname must serve
 * ONLY the mobile console, the vendor quotation portal (/v, its own vendor
 * login + cookie, spec 2026-10-19) and the endpoints they call. Dashboard pages, every
 * other /api/**, settings, runner/quotation surfaces are 404 on that hostname,
 * so the app-level surface matches what is actually meant to be exposed.
 * LAN / VPN hostnames are untouched.
 *
 * Hostnames come from MOBILE_PUBLIC_HOSTS (comma-separated, no scheme/port).
 * Empty → gating disabled (dev, UAT-on-LAN). A request is on the public edge
 * if ANY of its host candidates is configured — every X-Forwarded-Host hop,
 * plus Host — a spoofed X-Forwarded-Host can only add restriction, never
 * remove it. Application Proxy may rewrite Host to the internal URL, so list
 * that internal alias too (docs/deploy/entra-app-proxy.md, added later in
 * this plan).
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
  '/api/vitals', // real-user speed beacon from /m and /v pages (log-only)
  '/sw.js',
  '/sw-replay.js',
  '/manifest.webmanifest',
]);

const PREFIX_ALLOW = [
  '/m/',
  '/api/mobile/',
  '/v/',
  '/api/vendor/',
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
    (raw ?? '').split(',').flatMap((h) => {
      const normalised = h.trim().toLowerCase();
      return normalised ? [normalised] : [];
    }),
  );
}

/**
 * Every hostname this request could plausibly be addressed to: each
 * X-Forwarded-Host hop (comma-split, in order), followed by Host. Each entry
 * trimmed, lowercased, with any ":port" suffix stripped; blanks dropped.
 *
 * Deliberately a union rather than "trust the first hop" — Application Proxy
 * does not add X-Forwarded-Host and passes client-supplied headers straight
 * through, so a client can set X-Forwarded-Host to anything. Checking every
 * candidate means a spoofed header can only ADD a match (tightening the
 * gate), never remove the one Host already provides.
 */
export function requestHostCandidates(headers: Headers): string[] {
  const forwarded = headers.get('x-forwarded-host');
  const hops = forwarded ? forwarded.split(',') : [];
  const host = headers.get('host');
  return [...hops, ...(host ? [host] : [])].flatMap((h) => {
    const normalised = h.trim().toLowerCase().replace(/:\d+$/, '');
    return normalised ? [normalised] : [];
  });
}

/** The configured public hostname this request matches, or null if none do (or none are configured). */
export function matchedPublicHost(headers: Headers, publicHosts: Set<string>): string | null {
  if (publicHosts.size === 0) return null;
  for (const candidate of requestHostCandidates(headers)) {
    if (publicHosts.has(candidate)) return candidate;
  }
  return null;
}

export function isPublicMobileHost(headers: Headers, publicHosts: Set<string>): boolean {
  return matchedPublicHost(headers, publicHosts) !== null;
}

export function publicHostDecision(pathname: string): PublicHostDecision {
  if (pathname === '/') return 'redirect-to-m';
  if (DENY_UNDER_ALLOWED_PREFIX.has(pathname)) return 'deny';
  if (pathname === '/m' || pathname === '/v') return 'allow';
  if (EXACT_ALLOW.has(pathname)) return 'allow';
  if (PREFIX_ALLOW.some((prefix) => pathname.startsWith(prefix))) return 'allow';
  // Extension-based allow is for STATIC assets only — never let it reach into
  // /api/**, where an id-shaped segment (e.g. /api/settings/users/5.png) would
  // otherwise slip past the gate into a real route handler. /uploads/** and
  // /api/media/** already have their own PREFIX_ALLOW entries above.
  if (!pathname.startsWith('/api/') && (STATIC_EXT.test(pathname) || MEDIA_EXT.test(pathname))) return 'allow';
  return 'deny';
}
