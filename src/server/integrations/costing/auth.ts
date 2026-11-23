import crypto from 'crypto';
import type { NextRequest } from 'next/server';

/**
 * Shared-secret auth for the Costing Portal → FleetOps feed.
 *
 * The portal sends a static header; we compare it timing-safely against
 * COSTING_FEED_SECRET. Fails closed: secret unset or weak (under 32 chars)
 * → 503 (feed not enabled), mismatch → 401. A staff session cookie is never
 * consulted: only the key opens this route.
 */

export const COSTING_FEED_KEY_HEADER = 'x-integration-key';
export const COSTING_FEED_MIN_SECRET_LENGTH = 32;

export type CostingFeedAuthResult = { ok: true } | { ok: false; status: 401 | 503; error: string };

export function verifyCostingFeedKey(request: NextRequest): CostingFeedAuthResult {
  const secret = process.env.COSTING_FEED_SECRET ?? '';
  if (secret.length < COSTING_FEED_MIN_SECRET_LENGTH) {
    return { ok: false, status: 503, error: 'Costing feed is not enabled' };
  }

  const presented = request.headers.get(COSTING_FEED_KEY_HEADER) ?? '';
  const a = Buffer.from(presented);
  const b = Buffer.from(secret);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!match) {
    return { ok: false, status: 401, error: 'Invalid integration key' };
  }
  return { ok: true };
}
