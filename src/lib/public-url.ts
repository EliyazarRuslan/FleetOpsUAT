/**
 * Resolves the public-facing base URL for this app (no trailing slash).
 *
 * Strict precedence:
 *   1. If PUBLIC_APP_URL is set, always use it (production-safe, fixed origin).
 *   2. Otherwise, if NODE_ENV !== 'production', fall back to Host / X-Forwarded-Proto
 *      headers for dev convenience (localhost, ngrok, etc).
 *   3. In production with no PUBLIC_APP_URL, return null. The caller must fail closed
 *      (do NOT silently fall back to attacker-controllable headers).
 *
 * Required env var:
 *   PUBLIC_APP_URL=https://fleetops.example.com
 */

import type { NextRequest } from 'next/server';

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

export function resolvePublicAppUrl(request: NextRequest): string | null {
  const configured = process.env.PUBLIC_APP_URL?.trim();
  if (configured) {
    return stripTrailingSlash(configured);
  }

  if (process.env.NODE_ENV !== 'production') {
    const host = request.headers.get('host') || 'localhost:4010';
    const protocol = request.headers.get('x-forwarded-proto') || 'http';
    return `${protocol}://${host}`;
  }

  return null;
}
