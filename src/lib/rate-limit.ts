/**
 * Redis-backed sliding-window-ish rate limiter (INCR + EXPIRE).
 *
 * Dependencies:
 *   - ioredis (npm package)
 *   - REDIS_URL env var (default: redis://localhost:6379, see docker-compose.yml)
 *
 * Behavior:
 *   - Uses a single atomic pipeline: INCR <key> ; EXPIRE <key> <window-seconds> NX
 *     so the TTL is only set on the very first hit of a window.
 *   - In NODE_ENV === 'test', falls back to an in-memory map so tests don't need a
 *     live Redis instance (matches existing vitest setup).
 *   - If Redis is unreachable / errors out, we log a warning and ALLOW the request.
 *     Preferring availability over lockout in production; ops alerts on the warning.
 *
 * The function signature is async — callers must `await checkRateLimit(...)`.
 */

import Redis from 'ioredis';

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetIn: number;
}

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 5;
const KEY_PREFIX = 'rl:';

// In-memory fallback (used in tests, and as a transient cache key for warnings).
const memoryStore = new Map<string, RateLimitEntry>();

let redisClient: Redis | null = null;
let redisInitFailed = false;

function getRedis(): Redis | null {
  if (redisInitFailed) return null;
  if (redisClient) return redisClient;

  try {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    redisClient = new Redis(url, {
      // Don't retry forever — fail fast and let us fall through to "allow + warn".
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: false,
    });
    redisClient.on('error', (err: Error) => {
      // ioredis emits 'error' on transient network blips; log once per minute-ish
      // to avoid log floods. Keep simple: console.warn each time, ops can throttle.
      console.warn('[rate-limit] Redis error:', err.message);
    });
    return redisClient;
  } catch (err) {
    console.warn('[rate-limit] Failed to initialize Redis client; allowing all requests:', err);
    redisInitFailed = true;
    return null;
  }
}

function checkInMemory(key: string): RateLimitResult {
  const now = Date.now();
  const entry = memoryStore.get(key);

  if (!entry || now > entry.resetAt) {
    memoryStore.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, remaining: MAX_ATTEMPTS - 1, resetIn: WINDOW_MS };
  }

  entry.count++;

  if (entry.count > MAX_ATTEMPTS) {
    return { allowed: false, remaining: 0, resetIn: entry.resetAt - now };
  }

  return {
    allowed: true,
    remaining: MAX_ATTEMPTS - entry.count,
    resetIn: entry.resetAt - now,
  };
}

export async function checkRateLimit(key: string): Promise<RateLimitResult> {
  // Test environments use the in-memory path — no live Redis required.
  if (process.env.NODE_ENV === 'test') {
    return checkInMemory(key);
  }

  const redis = getRedis();
  if (!redis) {
    console.warn(`[rate-limit] Redis unavailable for key=${key}; allowing request (fail-open).`);
    return { allowed: true, remaining: MAX_ATTEMPTS, resetIn: WINDOW_MS };
  }

  const redisKey = `${KEY_PREFIX}${key}`;

  try {
    // Atomic: INCR then conditionally set expiry only on the first hit of the window.
    const pipeline = redis.multi();
    pipeline.incr(redisKey);
    pipeline.pexpire(redisKey, WINDOW_MS, 'NX');
    pipeline.pttl(redisKey);
    const results = await pipeline.exec();

    if (!results) {
      console.warn(`[rate-limit] Empty pipeline result for key=${key}; allowing request.`);
      return { allowed: true, remaining: MAX_ATTEMPTS, resetIn: WINDOW_MS };
    }

    // results: [[err, count], [err, expireResult], [err, ttlMs]]
    const incrErr = results[0]?.[0];
    const ttlErr = results[2]?.[0];
    if (incrErr || ttlErr) {
      console.warn(
        `[rate-limit] Redis pipeline error for key=${key}; allowing request:`,
        incrErr || ttlErr,
      );
      return { allowed: true, remaining: MAX_ATTEMPTS, resetIn: WINDOW_MS };
    }

    const count = Number(results[0]?.[1] ?? 0);
    const ttlMs = Number(results[2]?.[1] ?? WINDOW_MS);
    const resetIn = ttlMs > 0 ? ttlMs : WINDOW_MS;

    if (count > MAX_ATTEMPTS) {
      return { allowed: false, remaining: 0, resetIn };
    }

    return {
      allowed: true,
      remaining: Math.max(0, MAX_ATTEMPTS - count),
      resetIn,
    };
  } catch (err) {
    // Fail open — better to allow than to lock out the world if Redis goes down.
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[rate-limit] Redis call failed for key=${key}; allowing request: ${message}`);
    return { allowed: true, remaining: MAX_ATTEMPTS, resetIn: WINDOW_MS };
  }
}

// Cleanup stale in-memory entries (test path only). The Redis path uses TTLs.
if (typeof setInterval !== 'undefined' && process.env.NODE_ENV === 'test') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryStore) {
      if (now > entry.resetAt) {
        memoryStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);
}
