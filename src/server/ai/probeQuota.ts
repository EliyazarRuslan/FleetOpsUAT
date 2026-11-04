/**
 * Rate limits for live provider probes (create, edit, retest). Charged only
 * when a probe is about to run — after the cheap validation checks — so
 * typos and policy rejections never burn an admin's quota.
 */
import { checkRateLimit } from '@/lib/rate-limit';

const WINDOW_MS = 15 * 60 * 1000;
export const PROBE_LIMIT_PER_ADMIN = { max: 15, windowMs: WINDOW_MS } as const;
export const PROBE_LIMIT_GLOBAL = { max: 60, windowMs: WINDOW_MS } as const;

export type ProbeQuota = { ok: true } | { ok: false; retryAfterSec: number };

export async function consumeProbeQuota(userId: number): Promise<ProbeQuota> {
  const perAdmin = await checkRateLimit(`ai-providers:probe:user:${userId}`, { ...PROBE_LIMIT_PER_ADMIN });
  if (!perAdmin.allowed) return { ok: false, retryAfterSec: Math.ceil(perAdmin.resetIn / 1000) };
  const global = await checkRateLimit('ai-providers:probe:global', { ...PROBE_LIMIT_GLOBAL });
  if (!global.allowed) return { ok: false, retryAfterSec: Math.ceil(global.resetIn / 1000) };
  return { ok: true };
}
