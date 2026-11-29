import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout, isFetchTimeout } from './fetchWithTimeout';

/** A fetch that never answers until its signal aborts. */
function hangingFetch(): typeof fetch {
  return ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    })) as typeof fetch;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchWithTimeout', () => {
  it('returns the response when the upstream answers in time', async () => {
    const baseFetch = vi.fn(async () => new Response('ok', { status: 200 }));
    const res = await fetchWithTimeout('https://example.test/a', { timeoutMs: 1000 }, baseFetch);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });

  it('passes the caller init through and adds a signal', async () => {
    const baseFetch = vi.fn(async () => new Response(null, { status: 204 }));
    await fetchWithTimeout(
      'https://example.test/b',
      { method: 'POST', headers: { a: '1' }, cache: 'no-store', timeoutMs: 1000 },
      baseFetch,
    );
    const [, init] = baseFetch.mock.calls[0] as unknown as [string, RequestInit & { timeoutMs?: number }];
    expect(init.method).toBe('POST');
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.timeoutMs).toBeUndefined();
  });

  it('rejects with a timeout error when the upstream hangs', async () => {
    const err = await fetchWithTimeout('https://example.test/slow', { timeoutMs: 20 }, hangingFetch()).catch(
      (e: unknown) => e,
    );
    expect(isFetchTimeout(err)).toBe(true);
    expect(String((err as Error).message)).toContain('example.test');
  });

  it('still honours a caller abort signal', async () => {
    const caller = new AbortController();
    const pending = fetchWithTimeout(
      'https://example.test/c',
      { timeoutMs: 10_000, signal: caller.signal },
      hangingFetch(),
    ).catch((e: unknown) => e);
    caller.abort(new Error('caller gave up'));
    const err = await pending;
    expect(isFetchTimeout(err)).toBe(false);
    expect((err as Error).message).toBe('caller gave up');
  });

  it("'headers' mode stops the clock once headers arrive so a long body can stream", async () => {
    let seenSignal: AbortSignal | undefined;
    const baseFetch = vi.fn(async (_input: unknown, init?: RequestInit) => {
      seenSignal = init?.signal ?? undefined;
      return new Response('streamed', { status: 200 });
    }) as unknown as typeof fetch;
    const res = await fetchWithTimeout('https://example.test/media', { timeoutMs: 20, until: 'headers' }, baseFetch);
    await new Promise((r) => setTimeout(r, 60));
    expect(seenSignal?.aborted).toBe(false);
    expect(await res.text()).toBe('streamed');
  });

  it("'headers' mode times out when headers never arrive", async () => {
    const err = await fetchWithTimeout(
      'https://example.test/media',
      { timeoutMs: 20, until: 'headers' },
      hangingFetch(),
    ).catch((e: unknown) => e);
    expect(isFetchTimeout(err)).toBe(true);
  });

  it("'body' mode aborts a body that stalls mid-read", async () => {
    // A fetch whose headers arrive at once but whose body stops after one
    // chunk — and errors when the signal fires, as undici does.
    const stallingFetch = ((_input: unknown, init?: RequestInit) => {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('partial'));
          signal?.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    }) as typeof fetch;
    const res = await fetchWithTimeout('https://example.test/slow-body', { timeoutMs: 30 }, stallingFetch);
    const err = await res.text().catch((e: unknown) => e);
    expect(isFetchTimeout(err)).toBe(true);
  });

  it('isFetchTimeout is false for ordinary errors', () => {
    expect(isFetchTimeout(new Error('boom'))).toBe(false);
    expect(isFetchTimeout(null)).toBe(false);
  });
});
