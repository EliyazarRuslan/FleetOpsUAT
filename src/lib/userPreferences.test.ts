import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREFERENCE_TIMEOUT_MS, getPreference, putPreference } from './userPreferences';

/**
 * A hung request must not stall callers (the table-views write lane awaits
 * each one): every fetch carries a timeout signal, and its abort surfaces as
 * a plain error.
 */
let timeoutController: AbortController;

function hangingFetch() {
  return vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  }));
}

function stubTimeout() {
  timeoutController = new AbortController();
  return vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeoutController.signal);
}

const fireTimeout = () => timeoutController.abort(new DOMException('signal timed out', 'TimeoutError'));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('userPreferences timeouts', () => {
  it('GET and PUT both carry a 15 s timeout signal', async () => {
    const timeout = stubTimeout();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { key: 'k', value: 1 } })));
    vi.stubGlobal('fetch', fetchMock);
    await getPreference('k');
    await putPreference('k', 1);
    expect(PREFERENCE_TIMEOUT_MS).toBe(15_000);
    expect(timeout).toHaveBeenCalledWith(15_000);
    for (const [, init] of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect(init.signal).toBe(timeoutController.signal);
    }
  });

  it('a hung GET rejects with a timeout error once the signal fires', async () => {
    stubTimeout();
    vi.stubGlobal('fetch', hangingFetch());
    const pending = getPreference('k');
    fireTimeout();
    await expect(pending).rejects.toThrow('Saving or loading preferences timed out. Try again.');
  });

  it('a hung PUT rejects with a timeout error once the signal fires', async () => {
    stubTimeout();
    vi.stubGlobal('fetch', hangingFetch());
    const pending = putPreference('k', 1);
    fireTimeout();
    await expect(pending).rejects.toThrow('Saving or loading preferences timed out. Try again.');
  });

  it('a non-timeout network failure is rethrown unchanged', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(getPreference('k')).rejects.toThrow('Failed to fetch');
  });
});
