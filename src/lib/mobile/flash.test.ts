/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * This repo's jsdom + Node combination ships no working `window.sessionStorage`
 * (same gap `localStorageStub.ts` documents for `localStorage`) — install an
 * in-memory stub so `flash.ts` actually persists across calls in tests.
 */
function installSessionStorageStub(): Storage {
  const store = new Map<string, string>();
  const stub: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'sessionStorage', { value: stub, configurable: true });
  return stub;
}

let flash: typeof import('./flash');

beforeEach(async () => {
  installSessionStorageStub();
  vi.resetModules();
  flash = await import('./flash');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('setFlash / takeFlash', () => {
  it('round-trips a message and tone', () => {
    flash.setFlash('2 photos parked for Sync', 'warning');
    expect(flash.takeFlash()).toEqual({ message: '2 photos parked for Sync', tone: 'warning' });
  });

  it('is one-shot — a second read returns null', () => {
    flash.setFlash('hello', 'info');
    expect(flash.takeFlash()).not.toBeNull();
    expect(flash.takeFlash()).toBeNull();
  });

  it('returns null when nothing was set', () => {
    expect(flash.takeFlash()).toBeNull();
  });

  it('ignores an entry older than 60 seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    flash.setFlash('stale', 'warning');
    vi.setSystemTime(new Date('2026-01-01T00:01:01Z')); // 61s later
    expect(flash.takeFlash()).toBeNull();
  });

  it('accepts an entry right at the edge of the window', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    flash.setFlash('fresh', 'warning');
    vi.setSystemTime(new Date('2026-01-01T00:00:59Z')); // 59s later
    expect(flash.takeFlash()).toEqual({ message: 'fresh', tone: 'warning' });
  });

  it('removes the stored entry even when it is stale (does not linger)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    flash.setFlash('stale', 'info');
    vi.setSystemTime(new Date('2026-01-01T00:02:00Z'));
    expect(flash.takeFlash()).toBeNull();
    expect(window.sessionStorage.getItem('fleetops_flash')).toBeNull();
  });

  it('returns null and does not throw on malformed JSON', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.sessionStorage.setItem('fleetops_flash', 'not-json');
    expect(flash.takeFlash()).toBeNull();
    expect(errSpy).toHaveBeenCalled();
  });

  it('returns null for a stored payload with an invalid tone', () => {
    window.sessionStorage.setItem(
      'fleetops_flash',
      JSON.stringify({ message: 'x', tone: 'danger', at: Date.now() }),
    );
    expect(flash.takeFlash()).toBeNull();
  });

  it('returns null for a stored payload with an empty message', () => {
    window.sessionStorage.setItem(
      'fleetops_flash',
      JSON.stringify({ message: '', tone: 'warning', at: Date.now() }),
    );
    expect(flash.takeFlash()).toBeNull();
  });

  it('setFlash never throws when sessionStorage.setItem fails', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(window.sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    expect(() => flash.setFlash('x', 'warning')).not.toThrow();
    expect(errSpy).toHaveBeenCalled();
  });

  it('logs a storage failure only once per page lifetime, across repeated takeFlash calls', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(window.sessionStorage, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    // takeFlash() runs on every route change — simulate several.
    flash.takeFlash();
    flash.takeFlash();
    flash.takeFlash();
    expect(errSpy).toHaveBeenCalledTimes(1);
  });

  it('shares the log-once gate between setFlash and takeFlash failures', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(window.sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    vi.spyOn(window.sessionStorage, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    flash.setFlash('x', 'warning');
    flash.takeFlash();
    expect(errSpy).toHaveBeenCalledTimes(1);
  });
});
