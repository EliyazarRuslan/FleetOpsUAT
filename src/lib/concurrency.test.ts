import { describe, expect, it } from 'vitest';
import { createSemaphore, mapWithConcurrency } from './concurrency';

const tick = () => new Promise((r) => setTimeout(r, 1));

function tracker() {
  let active = 0;
  let peak = 0;
  return {
    async work<T>(value: T): Promise<T> {
      active += 1;
      peak = Math.max(peak, active);
      await tick();
      active -= 1;
      return value;
    },
    get peak() { return peak; },
  };
}

describe('createSemaphore', () => {
  it('never runs more than `max` tasks at once and resolves each with its own value', async () => {
    const t = tracker();
    const run = createSemaphore(3);
    const out = await Promise.all(Array.from({ length: 10 }, (_, i) => run(() => t.work(i))));
    expect(out).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(t.peak).toBe(3);
  });

  it('releases the slot when a task throws', async () => {
    const run = createSemaphore(1);
    await expect(run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await run(async () => 'next')).toBe('next');
  });

  it('rejects a non-positive limit', () => {
    expect(() => createSemaphore(0)).toThrow();
  });
});

describe('mapWithConcurrency', () => {
  it('keeps input order and caps the parallelism', async () => {
    const t = tracker();
    const out = await mapWithConcurrency([5, 6, 7, 8, 9, 10], 4, (n) => t.work(n * 2));
    expect(out).toEqual([10, 12, 14, 16, 18, 20]);
    expect(t.peak).toBe(4);
  });
});
