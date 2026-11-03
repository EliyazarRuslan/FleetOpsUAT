/**
 * Sliding-window-ish rate limiter (INCR + EXPIRE) with a resilient fallback.
 *
 * Dependencies:
 *   - ioredis (npm package)
 *   - REDIS_URL env var (default: redis://localhost:6379, see docker-compose.yml)
 *
 * Behavior:
 *   - When Redis is reachable, uses a single atomic pipeline:
 *       INCR <key> ; PEXPIRE <key> <window-ms> NX ; PTTL <key>
 *     so the TTL is only set on the very first hit of a window.
 *   - When Redis is NOT configured/reachable (e.g. bare-metal Windows deploy with
 *     no docker-compose redis), we DO NOT fail open. We fall back to an in-memory
 *     limiter that still enforces per-process limits. This keeps brute-force
 *     protection working without a live Redis.
 *   - Redis connection failures are detected once, after which we stop retrying
 *     (retryStrategy gives up) and stop creating new clients. This is critical:
 *     an infinite reconnect loop + per-request warning logs can flood a piped
 *     stdout (stdio: 'inherit'), and a full pipe buffer turns console.* into a
 *     BLOCKING write that freezes the Node event loop — hanging every request.
 *   - All warnings are throttled (at most once per minute) for the same reason.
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
  /**
   * True only on the hit that FIRST blocks a window (the (MAX_ATTEMPTS+1)th
   * hit) — false on every allowed result and on every later blocked hit in
   * the same window. Lets a caller audit-log a rate-limit trip once per
   * window instead of once per blocked request (see login-events.ts).
   */
  justTripped: boolean;
}

const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_MAX_ATTEMPTS = 5;
const KEY_PREFIX = 'rl:';
const MAX_REDIS_CONNECT_RETRIES = 5;

// In-memory store: used in tests, AND as the live fallback when Redis is down.
const memoryStore = new Map<string, RateLimitEntry>();

let redisClient: Redis | null = null;
let redisUnavailable = false;

// Throttled logging — a full piped stdout makes console.* block synchronously
// and can freeze the event loop, so never log on a hot path more than once/min.
let lastWarnAt = 0;
function warnThrottled(message: string): void {
  const now = Date.now();
  if (now - lastWarnAt < 60_000) return;
  lastWarnAt = now;
  console.warn(message);
}

function getRedis(): Redis | null {
  if (redisUnavailable) return null;
  if (redisClient) return redisClient;

  try {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    redisClient = new Redis(url, {
      // Per-command retry budget — fail fast and fall back to in-memory.
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: false,
      // Give up reconnecting after a handful of attempts. Returning null stops
      // ioredis from retrying forever (which would flood logs + churn sockets).
      retryStrategy: (times: number) => {
        if (times > MAX_REDIS_CONNECT_RETRIES) {
          markRedisUnavailable();
          return null;
        }
        return Math.min(times * 200, 2000);
      },
    });
    redisClient.on('error', (err: Error) => {
      warnThrottled(`[rate-limit] Redis error (falling back to in-memory): ${err.message}`);
    });
    redisClient.on('end', () => {
      // Connection closed for good (retryStrategy gave up).
      markRedisUnavailable();
    });
    return redisClient;
  } catch (err) {
    warnThrottled(`[rate-limit] Failed to init Redis; using in-memory limiter: ${err}`);
    markRedisUnavailable();
    return null;
  }
}

function markRedisUnavailable(): void {
  if (redisUnavailable) return;
  redisUnavailable = true;
  warnThrottled('[rate-limit] Redis unavailable — using in-memory rate limiter.');
  if (redisClient) {
    try {
      // Detach handlers and tear down so no further reconnects/logs occur.
      redisClient.removeAllListeners();
      redisClient.disconnect();
    } catch {
      // best-effort teardown
    }
    redisClient = null;
  }
}

/** Optional per-caller limits; defaults are the login-grade 5 per 15 minutes. */
export interface RateLimitOptions {
  max?: number;
  windowMs?: number;
}

function checkInMemoryWith(key: string, max: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const entry = memoryStore.get(key);

  if (!entry || now > entry.resetAt) {
    memoryStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: max - 1, resetIn: windowMs, justTripped: false };
  }

  entry.count++;

  if (entry.count > max) {
    return {
      allowed: false,
      remaining: 0,
      resetIn: entry.resetAt - now,
      justTripped: entry.count === max + 1,
    };
  }

  return {
    allowed: true,
    remaining: max - entry.count,
    resetIn: entry.resetAt - now,
    justTripped: false,
  };
}

/**
 * Store key for a limit policy. Default calls keep the bare key (unchanged);
 * a custom {max, windowMs} is part of the key so two policies can never share
 * (and corrupt) one counter.
 */
function storeKeyFor(key: string, opts: RateLimitOptions, max: number, windowMs: number): string {
  return opts.max === undefined && opts.windowMs === undefined ? key : `${key}|${max}|${windowMs}`;
}

export async function checkRateLimit(rawKey: string, opts: RateLimitOptions = {}): Promise<RateLimitResult> {
  const max = opts.max ?? DEFAULT_MAX_ATTEMPTS;
  const windowMs = opts.windowMs ?? DEFAULT_WINDOW_MS;
  const key = storeKeyFor(rawKey, opts, max, windowMs);
  const checkInMemory = (k: string) => checkInMemoryWith(k, max, windowMs);
  // Test environments use the in-memory path — no live Redis required.
  if (process.env.NODE_ENV === 'test') {
    return checkInMemory(key);
  }

  const redis = getRedis();
  // No Redis → enforce limits in-memory rather than failing open.
  if (!redis || redis.status !== 'ready') {
    return checkInMemory(key);
  }

  const redisKey = `${KEY_PREFIX}${key}`;

  try {
    // Atomic: INCR then conditionally set expiry only on the first hit of the window.
    const pipeline = redis.multi();
    pipeline.incr(redisKey);
    pipeline.pexpire(redisKey, windowMs, 'NX');
    pipeline.pttl(redisKey);
    const results = await pipeline.exec();

    if (!results) {
      return checkInMemory(key);
    }

    // results: [[err, count], [err, expireResult], [err, ttlMs]]
    const incrErr = results[0]?.[0];
    const ttlErr = results[2]?.[0];
    if (incrErr || ttlErr) {
      warnThrottled(`[rate-limit] Redis pipeline error; using in-memory: ${incrErr || ttlErr}`);
      return checkInMemory(key);
    }

    const count = Number(results[0]?.[1] ?? 0);
    const ttlMs = Number(results[2]?.[1] ?? windowMs);
    const resetIn = ttlMs > 0 ? ttlMs : windowMs;

    if (count > max) {
      return { allowed: false, remaining: 0, resetIn, justTripped: count === max + 1 };
    }

    return {
      allowed: true,
      remaining: Math.max(0, max - count),
      resetIn,
      justTripped: false,
    };
  } catch (err) {
    // Redis blipped mid-request — enforce in-memory instead of failing open.
    const message = err instanceof Error ? err.message : String(err);
    warnThrottled(`[rate-limit] Redis call failed; using in-memory: ${message}`);
    return checkInMemory(key);
  }
}

/**
 * Non-incrementing look at a counter kept by {@link checkRateLimit} (same key
 * + options). `allowed` is false once `max` hits are already recorded in the
 * window — use it to refuse BEFORE doing work, then call checkRateLimit only
 * when the attempt should count (e.g. failed logins only).
 */
export async function peekRateLimit(rawKey: string, opts: RateLimitOptions = {}): Promise<RateLimitResult> {
  const max = opts.max ?? DEFAULT_MAX_ATTEMPTS;
  const windowMs = opts.windowMs ?? DEFAULT_WINDOW_MS;
  const key = storeKeyFor(rawKey, opts, max, windowMs);
  const fromCount = (count: number, resetIn: number): RateLimitResult => ({
    allowed: count < max, remaining: Math.max(0, max - count), resetIn, justTripped: false,
  });
  const peekMemory = (): RateLimitResult => {
    const entry = memoryStore.get(key);
    const now = Date.now();
    return !entry || now > entry.resetAt ? fromCount(0, windowMs) : fromCount(entry.count, entry.resetAt - now);
  };
  if (process.env.NODE_ENV === 'test') return peekMemory();
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return peekMemory();
  try {
    const redisKey = `${KEY_PREFIX}${key}`;
    const [count, ttl] = await Promise.all([redis.get(redisKey), redis.pttl(redisKey)]);
    // A counter may also live in memory from a Redis outage: the stricter one wins.
    const fromRedis = fromCount(Number(count ?? 0), Number(ttl) > 0 ? Number(ttl) : windowMs);
    const fromMemory = peekMemory();
    return fromMemory.allowed ? fromRedis : fromMemory;
  } catch (err) {
    warnThrottled(`[rate-limit] Redis peek failed; using in-memory: ${err instanceof Error ? err.message : String(err)}`);
    return peekMemory();
  }
}

/** Clear a counter (e.g. a username's failed logins after a success). Best-effort. */
export async function resetRateLimit(rawKey: string, opts: RateLimitOptions = {}): Promise<void> {
  const max = opts.max ?? DEFAULT_MAX_ATTEMPTS;
  const windowMs = opts.windowMs ?? DEFAULT_WINDOW_MS;
  const key = storeKeyFor(rawKey, opts, max, windowMs);
  memoryStore.delete(key);
  if (process.env.NODE_ENV === 'test') return;
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return;
  try {
    await redis.del(`${KEY_PREFIX}${key}`);
  } catch (err) {
    warnThrottled(`[rate-limit] Redis reset failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// Cleanup stale in-memory entries. Runs whenever the in-memory path can be used
// (tests, or production fallback when Redis is down) to keep the map bounded.
// `unref()` so this timer never holds the process open on its own.
if (typeof setInterval !== 'undefined') {
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryStore) {
      if (now > entry.resetAt) {
        memoryStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  if (typeof cleanup.unref === 'function') cleanup.unref();
}
