import crypto from 'crypto';
import type { NextRequest } from 'next/server';

/**
 * Shared-secret auth for Maximo → FleetOps webhook routes.
 *
 * Maximo's HTTP endpoint handler sends a static header; we compare it
 * timing-safely against MAXIMO_WEBHOOK_SECRET. Routes must fail closed:
 * secret unset → 503 (integration not enabled), mismatch → 401.
 */

export const MAXIMO_KEY_HEADER = 'x-integration-key';

export type WebhookAuthResult = { ok: true } | { ok: false; status: 401 | 503; error: string };

export function verifyMaximoWebhook(request: NextRequest): WebhookAuthResult {
  const secret = process.env.MAXIMO_WEBHOOK_SECRET;
  if (!secret) {
    return { ok: false, status: 503, error: 'Maximo integration is not enabled' };
  }

  const presented = request.headers.get(MAXIMO_KEY_HEADER) ?? '';
  const a = Buffer.from(presented);
  const b = Buffer.from(secret);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!match) {
    return { ok: false, status: 401, error: 'Invalid integration key' };
  }
  return { ok: true };
}
