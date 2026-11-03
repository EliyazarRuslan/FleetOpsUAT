// Request guards for /api/vendor/* (spec §15): portal flag, CSRF (Origin vs Host),
// JSON content-type, and the vendor session. Every vendor JSON response is
// no-store so authenticated data never lands in a shared or browser cache.
import { NextResponse, type NextRequest } from 'next/server';
import { matchedPublicHost, parsePublicHosts } from '@/lib/public-host';
import { verifyVendorRequest, vendorPortalEnabled, type VendorPrincipal } from './session';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** NextResponse.json with `Cache-Control: no-store` always set. */
export function vendorJson(body: unknown, init: ResponseInit = {}): NextResponse {
  const headers = new Headers(init.headers);
  headers.set('Cache-Control', 'no-store');
  return NextResponse.json(body, { ...init, headers });
}

const forbidden = () => vendorJson({ success: false, error: 'Forbidden' }, { status: 403 });

/** First entry of a possibly comma-separated forwarded header, trimmed. */
function firstHost(value: string | null): string | null {
  const first = value?.split(',')[0]?.trim();
  return first || null;
}

/**
 * Entra App Proxy rewrites Host to the internal alias and adds no
 * X-Forwarded-Host, so on the public edge Origin never equals Host. A request
 * that arrived via a configured public host may instead carry an https Origin
 * naming one of those hosts (all ours; browsers can't forge Origin).
 */
function isPublicEdgeOrigin(req: Pick<NextRequest, 'headers'>, origin: URL): boolean {
  const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
  if (!matchedPublicHost(req.headers, publicHosts)) return false;
  return origin.protocol === 'https:' && origin.port === '' && publicHosts.has(origin.hostname.toLowerCase());
}

/** CSRF defence for cookie auth (spec §15): Origin must match Host on mutations. */
export function assertSameOrigin(req: Pick<NextRequest, 'method' | 'headers'>): NextResponse | null {
  if (!MUTATING.has(req.method)) return null;
  const origin = req.headers.get('origin');
  const host = firstHost(req.headers.get('x-forwarded-host')) ?? firstHost(req.headers.get('host'));
  if (!origin || !host) return forbidden();
  try {
    const url = new URL(origin);
    if (url.host !== host && !isPublicEdgeOrigin(req, url)) return forbidden();
  } catch {
    return forbidden();
  }
  return null;
}

/** Mutating requests must declare a JSON body, else 415. */
export function requireJson(req: Pick<NextRequest, 'method' | 'headers'>): NextResponse | null {
  if (!MUTATING.has(req.method)) return null;
  const type = req.headers.get('content-type')?.trim().toLowerCase() ?? '';
  const essence = type.split(';')[0].trim();
  if (essence === 'application/json') return null;
  return vendorJson({ success: false, error: 'Unsupported media type' }, { status: 415 });
}

export const isLocked = (lockedUntil: Date | null): lockedUntil is Date =>
  lockedUntil !== null && new Date(lockedUntil).getTime() > Date.now();

const sgtTime = (d: Date) =>
  d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });

/** 423 naming the SGT unlock time — only ever sent to someone who proved the password. */
export const lockedResponse = (lockedUntil: Date) =>
  vendorJson({ success: false, error: `Account locked — try again after ${sgtTime(new Date(lockedUntil))}` }, { status: 423 });

export const portalDisabled = () =>
  vendorJson({ success: false, error: 'Vendor portal is not enabled' }, { status: 503 });

export type VendorGuard = { principal: VendorPrincipal } | { response: NextResponse };

export async function requireVendor(
  req: NextRequest,
  opts: { allowPasswordChange?: boolean } = {},
): Promise<VendorGuard> {
  if (!vendorPortalEnabled()) return { response: portalDisabled() };
  const csrf = assertSameOrigin(req);
  if (csrf) return { response: csrf };
  const principal = await verifyVendorRequest(req);
  if (!principal) return { response: vendorJson({ success: false, error: 'Not signed in' }, { status: 401 }) };
  if (principal.mustChangePassword && !opts.allowPasswordChange) {
    return { response: vendorJson({ success: false, error: 'Password change required' }, { status: 403 }) };
  }
  return { principal };
}
