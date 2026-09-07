/** @vitest-environment jsdom */
// src/lib/offline/persistentStorage.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage } from './persistentStorage';

function stubStorage(impl: Partial<StorageManager> | undefined) {
  Object.defineProperty(navigator, 'storage', { value: impl, configurable: true });
}

afterEach(() => {
  stubStorage(undefined);
  vi.restoreAllMocks();
});

describe('requestPersistentStorage', () => {
  it('returns false when the API is missing', async () => {
    stubStorage(undefined);
    expect(await requestPersistentStorage()).toBe(false);
  });

  it('does not re-request when already persisted', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    stubStorage({ persisted: vi.fn().mockResolvedValue(true), persist });
    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('requests persistence and returns the browser decision', async () => {
    const persist = vi.fn().mockResolvedValue(false);
    stubStorage({ persisted: vi.fn().mockResolvedValue(false), persist });
    expect(await requestPersistentStorage()).toBe(false);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('returns false and warns when the API throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubStorage({
      persisted: vi.fn().mockRejectedValue(new Error('boom')),
      persist: vi.fn(),
    });
    expect(await requestPersistentStorage()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
