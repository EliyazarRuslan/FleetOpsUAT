import { describe, it, expect, vi } from 'vitest';
import { readBodyCapped } from './cappedBody';

const streamOf = (...chunks: number[]) => {
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const n of chunks) controller.enqueue(new Uint8Array(n).fill(7));
      controller.close();
    },
    cancel,
  });
  return { stream, cancel };
};

describe('readBodyCapped', () => {
  it('returns every byte when within the cap', async () => {
    const { stream } = streamOf(3, 4);
    const out = await readBodyCapped(stream, 7);
    expect(out?.byteLength).toBe(7);
    expect([...out!].every((b) => b === 7)).toBe(true);
  });

  it('null and cancels the stream as soon as the cap is passed', async () => {
    const { stream, cancel } = streamOf(4, 4, 4);
    expect(await readBodyCapped(stream, 7)).toBeNull();
    expect(cancel).toHaveBeenCalled();
  });

  it('an absent body is empty', async () => {
    expect((await readBodyCapped(null, 10))?.byteLength).toBe(0);
  });
});
