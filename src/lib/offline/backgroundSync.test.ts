/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKGROUND_SYNC_TAG, requestBackgroundSync } from './backgroundSync';

afterEach(() => vi.restoreAllMocks());

describe('requestBackgroundSync', () => {
  it('registers the flush tag when the API exists', async () => {
    const register = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: vi.fn().mockResolvedValue({ sync: { register } }) },
    });
    expect(await requestBackgroundSync()).toBe(true);
    expect(register).toHaveBeenCalledWith(BACKGROUND_SYNC_TAG);
  });

  it('returns false without throwing when unsupported', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined });
    expect(await requestBackgroundSync()).toBe(false);
  });

  it('returns false when getRegistration() has not settled with anything yet (no worker registered)', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: vi.fn().mockResolvedValue(undefined) },
    });
    expect(await requestBackgroundSync()).toBe(false);
  });

  it('returns false when the registration has no sync manager', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: vi.fn().mockResolvedValue({}) },
    });
    expect(await requestBackgroundSync()).toBe(false);
  });

  it('returns false and warns when registration rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue({ sync: { register: vi.fn().mockRejectedValue(new Error('denied')) } }),
      },
    });
    expect(await requestBackgroundSync()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('returns false and warns when getRegistration() itself rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: vi.fn().mockRejectedValue(new Error('boom')) },
    });
    expect(await requestBackgroundSync()).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
  });
});
