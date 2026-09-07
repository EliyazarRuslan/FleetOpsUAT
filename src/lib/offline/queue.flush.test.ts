// src/lib/offline/queue.flush.test.ts
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearQueue,
  discardQueued,
  enqueue,
  flushQueue,
  listQueued,
  retryAuthRejected,
  retryQueued,
  shouldWaitBeforeRetry,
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
    expect(a.lastAttemptAt).toBeUndefined();
    // Historical trail (total attempt count) is kept.
    expect(a.attempts).toBe(3);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okResponse());
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retryQueued clears lastAttemptAt so a user-initiated retry bypasses the backoff window', async () => {
    // Attempts=3 against a 500 would otherwise back off for minutes (see
    // shouldWaitBeforeRetry) — a runner who explicitly asked to retry must
    // not be made to wait that out.
    await enqueue({ ...item('a'), attempts: 3, lastStatus: 500, lastAttemptAt: Date.now() });
    await retryQueued('a');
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

  it('does not re-record a second consecutive network failure (nothing new to log)', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await flushQueue(() => 'tok');
    const [afterFirst] = await listQueued();
    expect(afterFirst.attempts).toBe(1);
    expect(afterFirst.lastStatus).toBe(0);
    const firstAttemptAt = afterFirst.lastAttemptAt;

    await flushQueue(() => 'tok');
    const [afterSecond] = await listQueued();
    expect(afterSecond.attempts).toBe(1);
    expect(afterSecond.lastAttemptAt).toBe(firstAttemptAt);
  });

  it('does not re-record an identical transient failure (same status and body twice)', async () => {
    await enqueue(item('a'));
    // A fresh Response per call — reusing one instance across calls would
    // throw on the second `.text()` (the body stream is already consumed).
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response('boom', { status: 500 })),
    );

    await flushQueue(() => 'tok');
    const [afterFirst] = await listQueued();
    expect(afterFirst.attempts).toBe(1);

    // Move lastAttemptAt back so the backoff window has elapsed and the item
    // is actually retried this pass (not skipped by shouldWaitBeforeRetry).
    const backdatedAt = (afterFirst.lastAttemptAt ?? 0) - 60_000;
    await enqueue({ ...afterFirst, lastAttemptAt: backdatedAt });

    await flushQueue(() => 'tok');
    const [afterSecond] = await listQueued();
    // Same status + same body as last time — nothing new to record.
    expect(afterSecond.attempts).toBe(1);
    expect(afterSecond.lastAttemptAt).toBe(backdatedAt);
  });
});

describe('shouldWaitBeforeRetry', () => {
  it('skips a transient failure until its backoff window elapses', () => {
    const now = Date.now();
    const justFailed = { ...item('a'), attempts: 1, lastStatus: 500, lastAttemptAt: now };
    expect(shouldWaitBeforeRetry(justFailed, now + 1000)).toBe(true);
    expect(shouldWaitBeforeRetry(justFailed, now + 31_000)).toBe(false);
  });

  it('never makes a network failure wait — it should retry on the very next pass', () => {
    const now = Date.now();
    const networkFailed = { ...item('a'), attempts: 1, lastStatus: 0, lastAttemptAt: now };
    expect(shouldWaitBeforeRetry(networkFailed, now + 1)).toBe(false);
  });

  it('does not wait when there have been no attempts yet', () => {
    expect(shouldWaitBeforeRetry(item('a'), Date.now())).toBe(false);
  });
});

describe('flushQueue backoff', () => {
  it('skips a transient failure on an immediate next pass', async () => {
    await enqueue(item('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 500 }));

    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();

    const result = await flushQueue(() => 'tok');
    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(fetchMock).toHaveBeenCalledOnce(); // not called again — still backing off
  });

  it('retries a transient failure once its backoff window has elapsed', async () => {
    await enqueue(item('a'));
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('boom', { status: 500 })));

    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();

    const [afterFirst] = await listQueued();
    await enqueue({ ...afterFirst, lastAttemptAt: Date.now() - 31_000 });

    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not back off a network-failed item — it retries on the very next pass', async () => {
    await enqueue(item('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();

    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
