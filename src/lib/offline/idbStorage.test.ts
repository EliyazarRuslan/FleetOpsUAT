import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from './idbStorage';

describe('idbStorage', () => {
  it('returns null for a missing key', async () => {
    expect(await idbStorage.getItem('nope')).toBeNull();
  });

  it('round-trips a string value', async () => {
    await idbStorage.setItem('k', 'v1');
    expect(await idbStorage.getItem('k')).toBe('v1');
  });

  it('overwrites on repeated setItem', async () => {
    await idbStorage.setItem('k2', 'first');
    await idbStorage.setItem('k2', 'second');
    expect(await idbStorage.getItem('k2')).toBe('second');
  });

  it('removeItem deletes the key and is a no-op when absent', async () => {
    await idbStorage.setItem('k3', 'x');
    await idbStorage.removeItem('k3');
    expect(await idbStorage.getItem('k3')).toBeNull();
    await expect(idbStorage.removeItem('k3')).resolves.toBeUndefined();
  });
});

describe('idbStorage without IndexedDB', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('degrades to an empty cache and does not throw', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.resetModules();
    const { idbStorage: fresh } = await import('./idbStorage');

    expect(await fresh.getItem('k')).toBeNull();
    await expect(fresh.setItem('k', 'v')).resolves.toBeUndefined();
    await expect(fresh.removeItem('k')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledTimes(2);

    warn.mockRestore();
    error.mockRestore();
  });
});

describe('idbStorage when the IndexedDB open request never settles', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.useRealTimers();
  });

  it('times out and resolves null instead of hanging the restore gate', async () => {
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.resetModules();
    vi.useFakeTimers();
    const { idbStorage: fresh } = await import('./idbStorage');

    const read = fresh.getItem('k');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await read).toBeNull();
    expect(warn).toHaveBeenCalledOnce();

    warn.mockRestore();
  });
});
