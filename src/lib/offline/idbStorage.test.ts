import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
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
