/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError, isOfflineError, mobileRequest } from './client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isOfflineError', () => {
  it('treats fetch network failures (TypeError) as offline', () => {
    expect(isOfflineError(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('treats our request timeout (TimeoutError) as offline', () => {
    expect(isOfflineError(new DOMException('timed out', 'TimeoutError'))).toBe(true);
  });

  it('does NOT treat a caller abort or an HTTP error as offline', () => {
    expect(isOfflineError(new DOMException('aborted', 'AbortError'))).toBe(false);
    expect(isOfflineError(new MobileApiError('Conflict', 409))).toBe(false);
    expect(isOfflineError(new Error('other'))).toBe(false);
  });
});

describe('mobileRequest timeout', () => {
  it('attaches a timeout signal to JSON requests by default', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { ok: 1 } }), { status: 200 }),
    );
    await mobileRequest('/api/mobile/ping', { method: 'POST', body: { a: 1 } });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('does not add a timeout to multipart uploads unless asked', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: 'url' }), { status: 200 }),
    );
    await mobileRequest('/api/mobile/photos', { method: 'POST', formData: new FormData() });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeUndefined();
  });

  it('rejects with TimeoutError when the server never answers within timeoutMs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        }),
    );
    await expect(
      mobileRequest('/api/mobile/slow', { method: 'POST', body: {}, timeoutMs: 20 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});
