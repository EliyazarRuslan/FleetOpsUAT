/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_READ_TIMEOUT_MS,
  DEFAULT_WRITE_TIMEOUT_MS,
  MobileApiError,
  MobileNetworkError,
  genId,
  isOfflineError,
  mobileApi,
  mobileRequest,
} from './client';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Rejects when the given fetch call's signal aborts; never resolves otherwise. */
function hangingFetch() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        const s = init?.signal;
        if (!s) return;
        if (s.aborted) reject(s.reason);
        else s.addEventListener('abort', () => reject(s.reason), { once: true });
      }),
  );
}

describe('isOfflineError', () => {
  it('treats MobileNetworkError as offline', () => {
    expect(isOfflineError(new MobileNetworkError('Failed to fetch'))).toBe(true);
  });

  it('treats our request timeout (TimeoutError) as offline', () => {
    expect(isOfflineError(new DOMException('timed out', 'TimeoutError'))).toBe(true);
  });

  it('does NOT treat a raw TypeError as offline', () => {
    expect(isOfflineError(new TypeError('Failed to fetch'))).toBe(false);
  });

  it('does NOT treat a caller abort, MobileApiError, or a plain Error as offline', () => {
    expect(isOfflineError(new DOMException('aborted', 'AbortError'))).toBe(false);
    expect(isOfflineError(new MobileApiError('Conflict', 409))).toBe(false);
    expect(isOfflineError(new Error('other'))).toBe(false);
  });
});

describe('mobileRequest network failures', () => {
  it('wraps a fetch TypeError rejection in MobileNetworkError with the original as cause', async () => {
    const original = new TypeError('Failed to fetch');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(original);

    const promise = mobileRequest('/api/mobile/x', { method: 'POST', body: {} });
    await expect(promise).rejects.toBeInstanceOf(MobileNetworkError);
    await promise.catch((err: unknown) => {
      expect((err as MobileNetworkError).cause).toBe(original);
    });
  });

  it('does not wrap a TypeError from serialising a circular body, and never calls fetch', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    const promise = mobileRequest('/api/mobile/x', { method: 'POST', body: circular });
    await expect(promise).rejects.toBeInstanceOf(TypeError);
    await expect(promise).rejects.not.toBeInstanceOf(MobileNetworkError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('mobileRequest error bodies', () => {
  it('keeps the server error code and body on MobileApiError (e.g. MILEAGE_BELOW_SERVICE)', async () => {
    const body = { success: false, error: 'below', code: 'MILEAGE_BELOW_SERVICE', floorKm: 45000, currentMileage: 1200 };
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status: 400 }));
    const err = await mobileRequest('/api/x', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MobileApiError);
    expect(err).toMatchObject({ message: 'below', status: 400, code: 'MILEAGE_BELOW_SERVICE', body });
  });

  it('has no code for a non-JSON error body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>', { status: 502 }));
    const err = await mobileRequest('/api/x').catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 502 });
    expect((err as MobileApiError).code).toBeUndefined();
    expect((err as MobileApiError).body).toBeUndefined();
  });
});

describe('mobileRequest timeouts', () => {
  it('applies the default read timeout to GET requests', async () => {
    hangingFetch();
    const promise = mobileRequest('/api/mobile/x');
    const assertion = expect(promise).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(DEFAULT_READ_TIMEOUT_MS);
    await assertion;
  });

  it('applies the (longer) default write timeout to POST requests, not the read timeout', async () => {
    hangingFetch();
    let settled = false;
    const promise = mobileRequest('/api/mobile/x', { method: 'POST', body: {} });
    promise.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );

    await vi.advanceTimersByTimeAsync(DEFAULT_READ_TIMEOUT_MS);
    expect(settled).toBe(false);

    const assertion = expect(promise).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(DEFAULT_WRITE_TIMEOUT_MS - DEFAULT_READ_TIMEOUT_MS);
    await assertion;
  });

  it('does not add a timeout to multipart uploads unless asked', async () => {
    const fetchMock = hangingFetch();
    const done = mobileRequest('/api/mobile/photos', { method: 'POST', formData: new FormData() });
    // Let microtasks flow so fetch is actually invoked before we inspect it.
    await vi.advanceTimersByTimeAsync(0);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    void done; // left pending deliberately; nothing to await
  });

  it('a caller abort wins over our timeout and is not treated as offline', async () => {
    hangingFetch();
    const ac = new AbortController();
    const promise = mobileRequest('/api/mobile/x', { method: 'POST', body: {}, signal: ac.signal });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    ac.abort();
    await assertion;
    await promise.catch((err: unknown) => {
      expect(isOfflineError(err)).toBe(false);
    });
  });

  it('still times out when a caller signal is attached but never aborted', async () => {
    hangingFetch();
    const ac = new AbortController();
    const promise = mobileRequest('/api/mobile/x', {
      method: 'POST',
      body: {},
      signal: ac.signal,
      timeoutMs: 50,
    });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(50);
    await assertion;
  });

  it('timeoutMs: 0 disables the timeout entirely', async () => {
    const fetchMock = hangingFetch();
    const done = mobileRequest('/api/mobile/x', { method: 'POST', body: {}, timeoutMs: 0 });
    await vi.advanceTimersByTimeAsync(0);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    void done;
  });

  it('clears the timeout timer once the request succeeds', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: 1 }), { status: 200 }),
    );
    await mobileRequest('/api/mobile/x', { method: 'POST', body: {} });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('still times out while the response body is being read, not just while waiting on headers', async () => {
    // fetch() resolves immediately with a Response, but the body stream
    // never delivers a chunk until the (combined) signal aborts — this
    // proves the timer isn't cleared right after fetch() settles.
    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      const bodySignal = init?.signal;
      const stream = new ReadableStream({
        pull() {
          return new Promise((_resolve, reject) => {
            if (!bodySignal) return;
            if (bodySignal.aborted) reject(bodySignal.reason);
            else bodySignal.addEventListener('abort', () => reject(bodySignal.reason), { once: true });
          });
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    });

    const promise = mobileRequest('/api/mobile/x', { timeoutMs: 50 });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(50);
    await assertion;
  });

  it('timeoutMs: NaN disables the timeout (no timer armed)', async () => {
    const fetchMock = hangingFetch();
    const done = mobileRequest('/api/mobile/x', { method: 'POST', body: {}, timeoutMs: NaN });
    await vi.advanceTimersByTimeAsync(0);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    void done;
  });

  it('an already-aborted caller signal rejects with AbortError and arms no timer', async () => {
    hangingFetch();
    const ac = new AbortController();
    ac.abort();
    const promise = mobileRequest('/api/mobile/x', { method: 'POST', body: {}, signal: ac.signal });
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(vi.getTimerCount()).toBe(0);
  });
});

/**
 * `genId()` feeds `clientPhotoId` / `clientReportId` / `clientClaimId`, which
 * the server turns into deterministic storage keys and dedupe keys. The
 * last-resort branch (no `crypto` at all) must therefore still be hard to
 * guess — a colliding id is a cross-user collision, not just a retry oddity.
 */
describe('mobileApi.put', () => {
  it('sends a JSON PUT and unwraps the envelope', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { ok: 1 } }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    await expect(mobileApi.put('/api/mobile/x', { a: 1 })).resolves.toEqual({ ok: 1 });
    const [path, init] = fetchSpy.mock.calls[0];
    expect(path).toBe('/api/mobile/x');
    expect(init).toMatchObject({ method: 'PUT', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } });
  });
});

describe('genId', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses crypto.randomUUID when it is available', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
    expect(genId()).toBe('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
  });

  it('builds a v4-shaped id from getRandomValues when randomUUID is missing', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (b: Uint8Array) => {
        b.fill(0xab);
        return b;
      },
    });
    expect(genId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('the no-crypto fallback draws more than one random segment (60+ bits)', () => {
    vi.stubGlobal('crypto', undefined);
    const randomSpy = vi.spyOn(Math, 'random');

    const id = genId();

    expect(randomSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(id).toMatch(/^[A-Za-z0-9_-]{1,120}$/);
  });

  it('the no-crypto fallback stays unique under a frozen clock', () => {
    vi.stubGlobal('crypto', undefined);
    const ids = new Set(Array.from({ length: 5000 }, () => genId()));
    expect(ids.size).toBe(5000);
  });
});
