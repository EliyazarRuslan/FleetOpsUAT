// src/lib/offline/queue.flush.test.ts
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearQueue,
  discardQueued,
  enqueue,
  flushQueue,
  isPermanentRejection,
  listQueued,
  resetBackoff,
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
  resetBackoff();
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

  it('a SECTION_LOCKED 409 sets the item aside with a voucher-specific message', async () => {
    await enqueue(makeItem('a', { conflictOn409: true }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(409, { success: false, error: 'locked', code: 'SECTION_LOCKED', sections: ['open'] }),
    );

    expect(await flushQueue(getToken)).toEqual({ sent: 0, failed: 1 });
    const [item] = await listQueued();
    expect(item.failed).toBe(true);
    expect(item.lastError).toBe('Not saved — that part of the voucher was signed and is locked');
  });

  it('sets a conflictOn409 item aside as failed on a 409, instead of the usual dedupe-remove', async () => {
    await enqueue(makeItem('a', { conflictOn409: true }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(409, { success: false, error: 'dup' }));

    const result = await flushQueue(getToken);

    expect(result).toEqual({ sent: 0, failed: 1 });
    const [item] = await listQueued();
    expect(item.failed).toBe(true);
    expect(item.lastStatus).toBe(409);
    expect(item.lastError).toBe('Conflict — changed elsewhere');
    expect(item.claimedUntil).toBeUndefined();
  });

  it('a plain 409 (no conflictOn409) keeps today\'s meaning: the item is removed', async () => {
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

  it('retryQueued does NOT strip a LIVE claim — leaves the item untouched and returns "in-flight"', async () => {
    // Regression: forcing a retry on an item another replayer (the worker,
    // or a live submitOrQueue send) is CURRENTLY sending would fire a
    // concurrent second send of the same body — a duplicate photo for
    // /api/mobile/photos, which has no server-side dedupe.
    await enqueue({
      ...item('a'),
      failed: true,
      retries: 3,
      lastStatus: 401,
      lastError: 'expired',
      claimedUntil: Date.now() + 60_000,
    });
    const result = await retryQueued('a');
    expect(result).toBe('in-flight');
    const [a] = await listQueued();
    expect(a.failed).toBe(true);
    expect(a.retries).toBe(3);
    expect(a.lastStatus).toBe(401);
    expect(a.claimedUntil).toBeDefined();

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await flushQueue(() => 'tok');
    expect(fetchMock).not.toHaveBeenCalled(); // still failed — flushQueue skips it too.
  });

  it('retryQueued DOES strip an EXPIRED claim — that is the stale case it exists to clear', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await enqueue({
      ...item('a'),
      failed: true,
      retries: 3,
      lastStatus: 401,
      claimedUntil: 1_000_000 - 1, // already expired
    });
    const result = await retryQueued('a');
    expect(result).toBe('reset');
    nowSpy.mockRestore();

    const [a] = await listQueued();
    expect(a.failed).toBeUndefined();
    expect(a.claimedUntil).toBeUndefined();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(okResponse());
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retryQueued returns "missing" for an id that does not exist', async () => {
    expect(await retryQueued('nope')).toBe('missing');
  });

  it('retryQueued grants a body-refusal (413/415/422/400) item only ONE more attempt, not a full budget', async () => {
    // A pre-failed oversized-photo item: three full attempts would re-upload
    // the same oversized blob three times over ~90s on one Retry tap.
    await enqueue({ ...item('a'), failed: true, retries: 3, lastStatus: 413, lastError: 'too large' });
    await retryQueued('a');
    const [afterRetry] = await listQueued();
    expect(afterRetry.failed).toBeUndefined();
    expect(afterRetry.retries).toBe(2); // MAX_RETRIES - 1: exactly one attempt left

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(413, { success: false }));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledOnce();

    const [afterFlush] = await listQueued();
    expect(afterFlush.failed).toBe(true); // set aside again after just the one attempt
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

  it('retryAuthRejected does not count (or touch) an auth-rejected item that is under a LIVE claim', async () => {
    await enqueue({
      ...item('a'),
      failed: true,
      retries: 3,
      lastStatus: 401,
      claimedUntil: Date.now() + 60_000,
    });
    await enqueue({ ...item('b'), retries: 1, lastStatus: 403, lastError: 'forbidden' });

    const count = await retryAuthRejected();
    expect(count).toBe(1); // only 'b' — 'a' is in-flight, left untouched.

    const items = await listQueued();
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId.a.failed).toBe(true);
    expect(byId.a.claimedUntil).toBeDefined();
    expect(byId.b.retries).toBeUndefined();
  });

  it('retryAuthRejected is a no-op (returns 0) when nothing was rejected for auth', async () => {
    await enqueue({ ...item('a'), retries: 1, lastStatus: 500 });
    expect(await retryAuthRejected()).toBe(0);
    const [a] = await listQueued();
    expect(a.retries).toBe(1);
    expect(a.lastStatus).toBe(500);
  });

  it('retryAuthRejected resets the other items and logs when one retryQueued call fails', async () => {
    await enqueue({ ...item('a'), retries: 1, lastStatus: 401 });
    await enqueue({ ...item('b'), retries: 1, lastStatus: 403 });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const originalPut = IDBObjectStore.prototype.put;
    const putSpy = vi
      .spyOn(IDBObjectStore.prototype, 'put')
      .mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        if ((value as { id?: string }).id === 'a') {
          throw new Error('boom');
        }
        return originalPut.call(this, value, key);
      });

    const count = await retryAuthRejected();
    putSpy.mockRestore();

    // Only 'b' was actually reset — 'a's put threw, aborting its transaction.
    expect(count).toBe(1);

    const items = await listQueued();
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId.a.lastStatus).toBe(401);
    expect(byId.b.lastStatus).toBeUndefined();

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('[offline queue] failed to reset item', 'a', expect.anything());
    errorSpy.mockRestore();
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

    // Backoff is now in-memory (keyed by id, not the record) — control
    // perceived time via Date.now() rather than backdating a record field.
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await flushQueue(() => 'tok');
    const [afterFirst] = await listQueued();
    expect(afterFirst.attempts).toBe(1);

    // Advance past the backoff window so the item is actually retried this
    // pass (not skipped by the in-memory backoff).
    nowSpy.mockReturnValue(1_000_000 + 31_000);
    await flushQueue(() => 'tok');
    const [afterSecond] = await listQueued();
    // Same status + same body as last time — nothing new to record.
    expect(afterSecond.attempts).toBe(1);
    expect(afterSecond.lastAttemptAt).toBe(afterFirst.lastAttemptAt);
  });
});

describe('shouldWaitBeforeRetry (in-memory, keyed by id)', () => {
  it('is false for an id with no recorded backoff state', () => {
    expect(shouldWaitBeforeRetry('never-seen', Date.now())).toBe(false);
  });
});

describe('flushQueue transient backoff (in-memory, escalates across repeated failures)', () => {
  it('escalates the backoff window across repeated transient failures, then eventually retries', async () => {
    await enqueue(item('a'));
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('boom', { status: 500 })));

    const base = Date.now();
    const nowSpy = vi.spyOn(Date, 'now');
    const at = (deltaSeconds: number) => base + deltaSeconds * 1000;

    // t=0: first failure — next attempt not allowed until +30 s.
    nowSpy.mockReturnValue(at(0));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // t=30 s: window elapsed — retried; next allowed at +90 s (30 s * 2^1 later).
    nowSpy.mockReturnValue(at(30));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // t=60 s: still inside the 30 s→90 s window — skipped, no fetch.
    nowSpy.mockReturnValue(at(60));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // t=90 s: window elapsed — retried; next allowed at +210 s (30 s * 2^2 later).
    nowSpy.mockReturnValue(at(90));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // t=150 s: still inside the 90 s→210 s window — skipped, no fetch.
    nowSpy.mockReturnValue(at(150));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // t=270 s: window elapsed — retried. 4 calls total by t=270 s, not 6.
    nowSpy.mockReturnValue(at(270));
    await flushQueue(() => 'tok');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('never backs off a network-failed item — it is fetched on every pass', async () => {
    await enqueue(item('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await flushQueue(() => 'tok');
    await flushQueue(() => 'tok');
    await flushQueue(() => 'tok');

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retryQueued clears the backoff so an immediate flush actually fetches again', async () => {
    await enqueue(item('a'));
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('boom', { status: 500 })));

    await flushQueue(() => 'tok'); // seeds backoff — next attempt not allowed for 30 s
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await flushQueue(() => 'tok'); // immediately again — still inside the window, skipped
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await retryQueued('a');
    await flushQueue(() => 'tok'); // a human retry must bypass backoff entirely
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('isPermanentRejection', () => {
  it('treats every 4xx except 408 and 429 as permanent', () => {
    expect(isPermanentRejection(400)).toBe(true);
    expect(isPermanentRejection(401)).toBe(true);
    expect(isPermanentRejection(403)).toBe(true);
    expect(isPermanentRejection(404)).toBe(true);
    expect(isPermanentRejection(413)).toBe(true);
    expect(isPermanentRejection(415)).toBe(true);
    expect(isPermanentRejection(422)).toBe(true);
    expect(isPermanentRejection(499)).toBe(true);
  });

  it('treats 408 (request timeout) and 429 (rate limited) as transient, not permanent', () => {
    expect(isPermanentRejection(408)).toBe(false);
    expect(isPermanentRejection(429)).toBe(false);
  });

  it('treats 5xx, 3xx and 2xx as not permanent', () => {
    expect(isPermanentRejection(500)).toBe(false);
    expect(isPermanentRejection(503)).toBe(false);
    expect(isPermanentRejection(304)).toBe(false);
    expect(isPermanentRejection(200)).toBe(false);
  });
});

describe('flushQueue permanent-rejection coverage (400-499 except 408/429)', () => {
  it('415 (unsupported media type) is bounded-retried then set aside — it used to fall between the sets and retry forever', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(415, { success: false, error: 'unsupported type' }));

    await flushQueue(getToken);
    await flushQueue(getToken);
    const pass3 = await flushQueue(getToken);
    expect(pass3).toEqual({ sent: 0, failed: 1 });

    const [a] = await listQueued();
    expect(a.retries).toBe(3);
    expect(a.failed).toBe(true);

    const fetchMock = vi.mocked(globalThis.fetch);
    const callsBeforePass4 = fetchMock.mock.calls.length;
    await flushQueue(getToken);
    expect(fetchMock.mock.calls.length).toBe(callsBeforePass4); // skipped — already set aside
  });

  it('keeps a 408 (request timeout) as transient — no bounded retry, no set-aside', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(408, { success: false, error: 'timeout' }));

    const result = await flushQueue(getToken);
    expect(result).toEqual({ sent: 0, failed: 1 });
    const [a] = await listQueued();
    expect(a.retries).toBeUndefined();
    expect(a.failed).toBeUndefined();
  });

  it('keeps a 429 (rate limited) as transient — no bounded retry, no set-aside', async () => {
    await enqueue(item('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(429, { success: false, error: 'rate limited' }));

    const result = await flushQueue(getToken);
    expect(result).toEqual({ sent: 0, failed: 1 });
    const [a] = await listQueued();
    expect(a.retries).toBeUndefined();
    expect(a.failed).toBeUndefined();
  });
});

describe('clearQueue', () => {
  it('also clears in-memory backoff state', async () => {
    await enqueue(item('a'));
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(new Response('boom', { status: 500 })));

    await flushQueue(getToken); // seeds backoff for 'a'
    expect(fetchMock).toHaveBeenCalledOnce();

    await clearQueue();
    await enqueue(item('a')); // same id, re-queued after a clear

    await flushQueue(getToken); // must NOT be skipped by a leftover backoff entry
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// Unit fixtures run as one authenticated owner; real session isolation is covered by the audit regressions.
vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));
