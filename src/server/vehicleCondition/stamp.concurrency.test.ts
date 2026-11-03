import { describe, expect, it, vi } from 'vitest';

// Review L5: a burst of condition uploads must not decode every photo at once.
// A fake sharp counts how many full decodes (normalise) are in flight.
const m = vi.hoisted(() => ({ active: 0, peak: 0 }));
vi.mock('sharp', () => {
  const tick = () => new Promise((r) => setTimeout(r, 2));
  const chain = (): Record<string, unknown> => {
    const self: Record<string, unknown> = {};
    for (const k of ['rotate', 'resize', 'flatten', 'png', 'composite', 'jpeg']) self[k] = () => self;
    self.metadata = async () => ({ format: 'jpeg' });
    self.toBuffer = async (opts?: { resolveWithObject?: boolean }) => {
      if (!opts?.resolveWithObject) return Buffer.from('stamped');
      m.active += 1;
      m.peak = Math.max(m.peak, m.active);
      await tick();
      m.active -= 1;
      return { data: Buffer.from('raw'), info: { width: 100, height: 100 } };
    };
    return self;
  };
  const sharp = Object.assign(() => chain(), { format: {} });
  return { default: sharp };
});

import { STAMP_CONCURRENCY, stampConditionPhoto } from './stamp';

describe('stampConditionPhoto — decode concurrency', () => {
  it(`decodes at most ${3} photos at a time, and every stamp still completes`, async () => {
    const meta = { at: new Date(), gps: null, plate: 'SNB1', inspector: 'A' };
    const out = await Promise.all(Array.from({ length: 9 }, () => stampConditionPhoto(Buffer.from('x'), meta)));
    expect(out).toHaveLength(9);
    expect(STAMP_CONCURRENCY).toBe(3);
    expect(m.peak).toBe(STAMP_CONCURRENCY);
  });
});
