/**
 * Minimal async concurrency limits for memory-heavy work (image decodes,
 * PDF embeds) — one decoded 2560px photo is tens of MB, so "all in parallel"
 * does not scale with photo count.
 */

export type Semaphore = <T>(task: () => Promise<T>) => Promise<T>;

/** Run tasks through at most `max` concurrent slots (FIFO wait queue). */
export function createSemaphore(max: number): Semaphore {
  if (!Number.isInteger(max) || max < 1) throw new Error(`Semaphore limit must be a positive integer, got ${max}`);
  let active = 0;
  const waiting: (() => void)[] = [];

  const acquire = async (): Promise<void> => {
    if (active < max) {
      active += 1;
      return;
    }
    // The releasing task hands its slot straight over, so `active` is unchanged.
    await new Promise<void>((resolve) => waiting.push(resolve));
  };
  const release = (): void => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  return async (task) => {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
}

/** `Promise.all(items.map(fn))` with at most `limit` calls in flight; output keeps input order. */
export function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const run = createSemaphore(limit);
  return Promise.all(items.map((item, index) => run(() => fn(item, index))));
}
