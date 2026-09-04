/**
 * Tiny in-process helpers shared by the Management Dashboard loaders.
 *
 * `cached` is a per-process TTL memo keyed by the resolved window — the four
 * tabs poll every 60 s from every open wallboard, and the loaders fan out into
 * dozens of queries, so identical windows must not re-hit the database. It
 * caches the in-flight promise (concurrent callers share one load) and drops it
 * on rejection so a transient failure is never served from cache.
 *
 * `pLimit` bounds the per-crew fan-out; without it a 40-crew month opens 40
 * concurrent connections against the read pool.
 */

interface Entry {
  expiresAt: number;
  value: Promise<unknown>;
}

const store = new Map<string, Entry>();

/** Drop everything already expired — keeps the map from growing with stale windows. */
function prune(now: number): void {
  for (const [key, entry] of store) {
    if (entry.expiresAt <= now) store.delete(key);
  }
}

/** Default TTL sits above the page's 60 s poll so consecutive polls hit the memo, not the DB. */
export const DEFAULT_TTL_MS = 90_000;

export async function cached<T>(key: string, load: () => Promise<T>, ttlMs = DEFAULT_TTL_MS): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expiresAt > now) return hit.value as Promise<T>;

  prune(now);
  const value = load();
  store.set(key, { expiresAt: now + ttlMs, value });
  try {
    return await value;
  } catch (error) {
    store.delete(key);
    throw error;
  }
}

/** Test/ops escape hatch — forget every memoised window. */
export function clearCache(): void {
  store.clear();
}

/** Bounded concurrency: `const limit = pLimit(6); await Promise.all(xs.map((x) => limit(() => load(x))))`. */
export function pLimit(concurrency: number): <T>(fn: () => Promise<T>) => Promise<T> {
  const queue: Array<() => void> = [];
  let active = 0;

  const next = () => {
    active -= 1;
    queue.shift()?.();
  };

  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active += 1;
        fn().then(resolve, reject).finally(next);
      };
      if (active < concurrency) run();
      else queue.push(run);
    });
}
