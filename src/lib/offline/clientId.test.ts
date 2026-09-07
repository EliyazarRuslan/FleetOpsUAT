/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import { clearStableClientId, getStableClientId, stableClientIdKey } from './clientId';

function installStorage() {
  const store = new Map<string, string>();
  const stub: Storage = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (k) => store.get(k) ?? null,
    key: (i) => Array.from(store.keys())[i] ?? null,
    removeItem: (k) => { store.delete(k); },
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  Object.defineProperty(window, 'localStorage', { value: stub, configurable: true });
}

beforeEach(installStorage);

describe('getStableClientId', () => {
  it('returns the same id for the same scope across calls (survives a remount)', () => {
    const a = getStableClientId('breakdown:job-1');
    const b = getStableClientId('breakdown:job-1');
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(10);
  });
  it('returns different ids for different scopes', () => {
    expect(getStableClientId('breakdown:job-1')).not.toBe(getStableClientId('breakdown:job-2'));
  });
  it('clearStableClientId forces a new id next time', () => {
    const first = getStableClientId('claim:new');
    clearStableClientId('claim:new');
    expect(getStableClientId('claim:new')).not.toBe(first);
  });
  it('stores under a namespaced key', () => {
    getStableClientId('detailing:job-9');
    expect(window.localStorage.getItem(stableClientIdKey('detailing:job-9'))).toBeTruthy();
  });
  it('still returns an id when localStorage is unavailable', () => {
    Object.defineProperty(window, 'localStorage', { value: undefined, configurable: true });
    expect(getStableClientId('claim:new')).toBeTruthy();
  });
});
