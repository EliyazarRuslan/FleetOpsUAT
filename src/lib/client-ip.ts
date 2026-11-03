import { isIP } from 'node:net';
import type { NextRequest } from 'next/server';

function normalizeProxyIp(value: string | null | undefined): string {
  const raw = value?.trim();
  if (!raw) return 'unknown';

  if (isIP(raw)) return raw;

  const bracketedIpv6 = raw.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketedIpv6 && isIP(bracketedIpv6[1]) === 6) {
    return bracketedIpv6[1];
  }

  const ipv4WithPort = raw.match(/^(.+):(\d+)$/);
  if (ipv4WithPort && isIP(ipv4WithPort[1]) === 4) {
    return ipv4WithPort[1];
  }

  return 'unknown';
}

/**
 * Client IP for rate-limit keys and login audit rows.
 *
 * Uses the RIGHTMOST X-Forwarded-For hop — the one appended by the proxy
 * nearest to us (Entra Application Proxy connector, DMZ nginx), which a client
 * cannot forge. Leftmost hops are attacker-controlled. Falls back to X-Real-IP,
 * then 'unknown' (NextRequest exposes no socket address).
 *
 * Behind Entra Application Proxy every request arrives from the connector on
 * the app server itself, so a per-IP limiter that ignored this header would
 * throttle all drivers as one client. Verify the header actually reaches this
 * code once the pilot is behind the proxy.
 */
export function getClientIp(request: Pick<NextRequest, 'headers'>): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const last = forwarded.split(',').pop()?.trim();
    if (last) return normalizeProxyIp(last);
  }
  return normalizeProxyIp(request.headers.get('x-real-ip'));
}
