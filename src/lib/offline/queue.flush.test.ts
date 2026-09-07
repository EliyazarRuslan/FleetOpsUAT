// src/lib/offline/queue.flush.test.ts
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearQueue,
  discardQueued,
  enqueue,
  failedCount,
  flushQueue,
  listQueued,
  retryAuthRejected,
  retryQueued,
} from './queue';

const getToken = () => 'tok';

function makeItem(id: string, overrides: Partial<Parameters<typeof enqueue>[0]> = {}) {
  return {
    id,
    url: `/api/mobile/things/${id}`,
    method: 'POST',
    body: { hello: id },
    kind: 'thing',
    createdAt: Date.now(),
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown = { success: status < 300, data: null }): Response {
  return new Response(JSON.stringify(body), { status });
}

function item(id: string, overrides: Partial<Parameters<typeof enqueue>[0]> = {}) {
  return makeItem(id, overrides);
}

function okResponse(): Response {
  return jsonResponse(200);
}

beforeEach(async () => {
  await clearQueue();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('flushQueue', () => {
  it('removes an item on a 2xx response and counts it as sent', async () => {
    await enqueue(makeItem('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(201));

    const result = await flushQueue(getToken);

    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(await listQueued()).toEqual([]);
  });

  it('removes an item on a 409 (server-side dedupe)', async () => {
    await enqueue(makeItem('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(409, { success: false, error: 'dup' }));

    const result = await flushQueue(getToken);

    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(await listQueued()).toEqual([]);
  });

  it('keeps an item on a 401 with an incremented retries count, and sets it aside after MAX_RETRIES passes', async () => {
    await enqueue(makeItem('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(401, { success: false, error: 'expired' }));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const pass1 = await flushQueue(getToken);
    expect(pass1).toEqual({ sent: 0, failed: 1 });
    let [item] = await listQueued();
    expect(item.retries).toBe(1);
    expect(item.failed).toBeUndefined();

    const pass2 = await flushQueue(getToken);
    expect(pass2).toEqual({ sent: 0, failed: 1 });
    [item] = await listQueued();
    expect(item.retries).toBe(2);
    expect(item.failed).toBeUndefined();

    const pass3 = await flushQueue(getToken);
    expect(pass3).toEqual({ sent: 0, failed: 1 });
    [item] = await listQueued();
    expect(item.retries).toBe(3);
    expect(item.failed).toBe(true);
    expect(item.lastStatus).toBe(401);
    expect(item.attempts).toBe(3);
    expect(warnSpy).toHaveBeenCalled();

    const fetchMock = vi.mocked(globalThis.fetch);
    const callsBeforePass4 = fetchMock.mock.calls.length;
    const pass4 = await flushQueue(getToken);
    expect(pass4).toEqual({ sent: 0, failed: 0 });
    expect(fetchMock.mock.calls.length).toBe(callsBeforePass4); // skipped — fetch not called again
  });

  it('keeps an item on a 500 without incrementing retries', async () => {
    await enqueue(makeItem('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(500, { success: false, error: 'boom' }));

    const result = await flushQueue(getToken);

    expect(result).toEqual({ sent: 0, failed: 1 });
    const [item] = await listQueued();
    expect(item.retries).toBeUndefined();
    expect(item.failed).toBeUndefined();
  });

  it('stops the whole pass on a network error, leaving all items queued', async () => {
    await enqueue(makeItem('a'));
    await enqueue(makeItem('b'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await flushQueue(getToken);

    expect(result).toEqual({ sent: 0, failed: 0 });
    const remaining = await listQueued();
    expect(remaining).toHaveLength(2);
  });

  it('sends the bearer token and, when AbortSignal.timeout exists, an AbortSignal', async () => {
    await enqueue(makeItem('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200));

    await flushQueue(getToken);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('still flushes successfully when AbortSignal.timeout is unavailable (older WebView)', async () => {
    await enqueue(makeItem('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(200));

    const originalTimeout = AbortSignal.timeout;
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true });
    try {
      const result = await flushQueue(getToken);
      expect(result).toEqual({ sent: 1, failed: 0 });
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.signal).toBeUndefined();
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', { value: originalTimeout, configurable: true });
    }
  });

  it('records attempt bookkeeping on a transient 500', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 500 }));
    await flushQueue(() => 'tok');
    const [a] = await listQueued();
    expect(a.attempts).toBe(1);
    expect(a.lastStatus).toBe(500);
    expect(a.lastError).toBe('boom');
    expect(a.lastAttemptAt).toBeGreaterThan(0);
  });

  it('records a network failure as status 0 / "network" on the item it stopped at', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await flushQueue(() => 'tok');
    const [a] = await listQueued();
    expect(a.lastStatus).toBe(0);
    expect(a.lastError).toBe('network');
  });

  it('retryQueued clears the set-aside flag, retry count, and last-failure fields so the next pass sends it', async () => {
    await enqueue({
      ...item('a'),
      failed: true,
      retries: 3,
      lastStatus: 401,
      lastError: 'expired',
      attempts: 3,
      lastAttemptAt: 12345,
    });
    await retryQueued('a');
    const [a] = await listQueued();
    expect(a.failed).toBeUndefined();
    expect(a.retries).toBeUndefined();
    expect(a.lastStatus).toBeUndefined();
    expect(a.lastError).toBeUndefined();
    // Historical trail is kept.
    expect(a.attempts).toBe(3);
    expect(a.lastAttemptAt).toBe(12345);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okResponse());
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retryAuthRejected resets every item last rejected for 401 or 403, leaving others alone', async () => {
    await enqueue({ ...item('a'), failed: true, retries: 3, lastStatus: 401, lastError: 'expired' });
    await enqueue({ ...item('b'), retries: 1, lastStatus: 403, lastError: 'forbidden' });
    await enqueue({ ...item('c'), retries: 2, lastStatus: 500, lastError: 'boom' });

    const count = await retryAuthRejected();
    expect(count).toBe(2);

    const items = await listQueued();
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));

    expect(byId.a.failed).toBeUndefined();
    expect(byId.a.retries).toBeUndefined();
    expect(byId.a.lastStatus).toBeUndefined();

    expect(byId.b.retries).toBeUndefined();
    expect(byId.b.lastStatus).toBeUndefined();

    // Untouched — its last failure was not an auth rejection.
    expect(byId.c.retries).toBe(2);
    expect(byId.c.lastStatus).toBe(500);
  });

  it('retryAuthRejected is a no-op (returns 0) when nothing was rejected for auth', async () => {
    await enqueue({ ...item('a'), retries: 1, lastStatus: 500 });
    expect(await retryAuthRejected()).toBe(0);
    const [a] = await listQueued();
    expect(a.retries).toBe(1);
    expect(a.lastStatus).toBe(500);
  });

  it('discardQueued removes the item', async () => {
    await enqueue(item('a'));
    await discardQueued('a');
    expect(await listQueued()).toHaveLength(0);
  });

  it('failedCount counts only set-aside items', async () => {
    await enqueue({ ...item('a'), failed: true });
    await enqueue(item('b'));
    expect(await failedCount()).toBe(1);
  });
});
