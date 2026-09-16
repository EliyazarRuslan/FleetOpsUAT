/**
 * Dual-origin Azure AD redirect URIs for LAN vs public mobile edge.
 *
 * App Proxy rewrites Host to the internal alias (e.g. fleetops-mobile.internal)
 * and does not send X-Forwarded-Host, so the external hostname cannot be
 * recovered from the callback request. Initiation therefore embeds the exact
 * OAuth redirect_uri in the signed `state` JWT; the callback only accepts a
 * value that appears in the configured allow-list.
 *
 * Env:
 *   AZURE_AD_REDIRECT_URI         — LAN / desktop reply URL (existing)
 *   AZURE_AD_PUBLIC_REDIRECT_URI  — App Proxy / public reply URL (optional;
 *                                   otherwise derived from the first non-
 *                                   `.internal` entry in MOBILE_PUBLIC_HOSTS)
 *   MOBILE_PUBLIC_HOSTS           — gates public edge + supplies canonical host
 *   PUBLIC_APP_URL                — fallback when no static LAN URI is set
 */

import type { NextRequest } from 'next/server';
import { matchedPublicHost, parsePublicHosts } from '@/lib/public-host';
import { resolvePublicAppUrl } from '@/lib/public-url';

const WEB_CALLBACK_PATH = '/api/auth/sso/callback';
const MOBILE_CALLBACK_PATH = '/api/mobile/auth/sso/callback';

export type SsoCallbackKind = 'web' | 'mobile';

export interface SsoRedirectChoice {
  /** Exact OAuth redirect_uri (must match Entra app registration). */
  redirectUri: string;
  /** Origin used for post-login Location headers (no trailing slash). */
  base: string;
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

function originOf(absoluteUrl: string): string | null {
  try {
    return new URL(absoluteUrl).origin;
  } catch {
    return null;
  }
}

/** First configured public hostname that browsers can actually open (not .internal). */
export function canonicalExternalPublicHost(
  rawHosts: string | undefined = process.env.MOBILE_PUBLIC_HOSTS,
): string | null {
  for (const part of (rawHosts ?? '').split(',')) {
    const host = part.trim().toLowerCase().replace(/:\d+$/, '');
    if (!host) continue;
    if (host === 'localhost' || host.endsWith('.localhost')) continue;
    if (host.endsWith('.internal')) continue;
    // Loopback / RFC1918-looking single labels are not usable as public reply hosts.
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) continue;
    return host;
  }
  return null;
}

function configuredUri(envName: string): string | null {
  const raw = process.env[envName]?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return stripTrailingSlash(u.href);
  } catch {
    return null;
  }
}

function publicWebRedirectUri(): string | null {
  const explicit = configuredUri('AZURE_AD_PUBLIC_REDIRECT_URI');
  if (explicit) return explicit;
  const host = canonicalExternalPublicHost();
  return host ? `https://${host}${WEB_CALLBACK_PATH}` : null;
}

function publicMobileRedirectUri(): string | null {
  const explicit = configuredUri('AZURE_AD_PUBLIC_MOBILE_REDIRECT_URI');
  if (explicit) return explicit;
  const mobileStatic = configuredUri('AZURE_AD_MOBILE_REDIRECT_URI');
  // Only treat AZURE_AD_MOBILE_REDIRECT_URI as the public reply when its host is
  // on the public allow-list (legacy env was meant for a dedicated mobile URI).
  if (mobileStatic) {
    const host = new URL(mobileStatic).hostname.toLowerCase();
    const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
    if (publicHosts.has(host) && !host.endsWith('.internal')) return mobileStatic;
  }
  const host = canonicalExternalPublicHost();
  return host ? `https://${host}${MOBILE_CALLBACK_PATH}` : null;
}

function lanWebRedirectUri(request: NextRequest): string | null {
  const staticUri = configuredUri('AZURE_AD_REDIRECT_URI');
  if (staticUri) return staticUri;
  const base = resolvePublicAppUrl(request);
  return base ? `${base}${WEB_CALLBACK_PATH}` : null;
}

function lanMobileRedirectUri(request: NextRequest): string | null {
  const staticUri = configuredUri('AZURE_AD_MOBILE_REDIRECT_URI');
  if (staticUri) {
    const host = new URL(staticUri).hostname.toLowerCase();
    const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
    // If the static mobile URI is already the public one, LAN start should use PUBLIC_APP_URL.
    if (!(publicHosts.has(host) && !host.endsWith('.internal'))) return staticUri;
  }
  const base = resolvePublicAppUrl(request);
  return base ? `${base}${MOBILE_CALLBACK_PATH}` : null;
}

/** True when this request hit a configured MOBILE_PUBLIC_HOSTS name (incl. internal alias). */
export function isPublicEdgeRequest(request: NextRequest): boolean {
  const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
  return matchedPublicHost(request.headers, publicHosts) !== null;
}

/**
 * Pick the OAuth redirect_uri for an SSO start. Public-edge requests use the
 * App Proxy hostname; LAN uses AZURE_AD_REDIRECT_URI / PUBLIC_APP_URL.
 */
export function resolveSsoStartRedirect(
  request: NextRequest,
  kind: SsoCallbackKind = 'web',
): SsoRedirectChoice | null {
  const onPublicEdge = isPublicEdgeRequest(request);
  const redirectUri = onPublicEdge
    ? kind === 'web'
      ? publicWebRedirectUri()
      : publicMobileRedirectUri()
    : kind === 'web'
      ? lanWebRedirectUri(request)
      : lanMobileRedirectUri(request);

  if (!redirectUri) return null;
  const base = originOf(redirectUri);
  if (!base) return null;
  return { redirectUri, base };
}

/** Exact allow-list of reply URLs that may appear in a signed state JWT. */
export function ssoRedirectUriAllowlist(kind: SsoCallbackKind = 'web'): Set<string> {
  const out = new Set<string>();
  const add = (u: string | null) => {
    if (u) out.add(u);
  };

  if (kind === 'web') {
    add(configuredUri('AZURE_AD_REDIRECT_URI'));
    add(publicWebRedirectUri());
    const pub = process.env.PUBLIC_APP_URL?.trim();
    if (pub) {
      try {
        add(`${stripTrailingSlash(new URL(pub).origin)}${WEB_CALLBACK_PATH}`);
      } catch {
        /* ignore */
      }
    }
  } else {
    add(configuredUri('AZURE_AD_MOBILE_REDIRECT_URI'));
    add(configuredUri('AZURE_AD_PUBLIC_MOBILE_REDIRECT_URI'));
    add(publicMobileRedirectUri());
    const pub = process.env.PUBLIC_APP_URL?.trim();
    if (pub) {
      try {
        add(`${stripTrailingSlash(new URL(pub).origin)}${MOBILE_CALLBACK_PATH}`);
      } catch {
        /* ignore */
      }
    }
  }
  return out;
}

/**
 * Resolve redirect_uri + base for the callback. Prefer the allow-listed value
 * carried in `state`; otherwise fall back to LAN static / PUBLIC_APP_URL
 * (legacy states issued before dual-origin support).
 */
export function resolveSsoCallbackRedirect(
  request: NextRequest,
  stateRedirectUri: string | undefined,
  kind: SsoCallbackKind = 'web',
): SsoRedirectChoice | null {
  if (stateRedirectUri) {
    const allow = ssoRedirectUriAllowlist(kind);
    if (allow.has(stateRedirectUri)) {
      const base = originOf(stateRedirectUri);
      if (base) return { redirectUri: stateRedirectUri, base };
    }
  }

  // Legacy / missing state claim: LAN static only (never invent a public URI
  // from Host — App Proxy Host is the internal alias).
  const redirectUri = kind === 'web' ? lanWebRedirectUri(request) : lanMobileRedirectUri(request);
  if (!redirectUri) return null;
  const base = originOf(redirectUri);
  if (!base) return null;
  return { redirectUri, base };
}
