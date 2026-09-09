import type { NextRequest } from 'next/server';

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
    if (last) return last;
  }
  const real = request.headers.get('x-real-ip')?.trim();
  return real || 'unknown';
}
