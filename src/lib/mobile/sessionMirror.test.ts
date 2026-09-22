import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbStorage } from '@/lib/offline/idbStorage';
import { MIRRORED_TOKEN_KEY, clearMirroredToken, mirrorToken } from './sessionMirror';

describe('session mirror', () => {
  it('writes and clears the token in the shared kv store', async () => {
    await mirrorToken('tok-1');
    expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBe('tok-1');
    await clearMirroredToken();
    expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBeNull();
  });
});


it('retires the ownership-unaware worker key and serializes login then logout', async () => {
  await idbStorage.setItem('fleetops_mobile_token', 'old-token');
  await Promise.all([mirrorToken('new-token'), clearMirroredToken()]);
  expect(await idbStorage.getItem('fleetops_mobile_token')).toBeNull();
  expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBeNull();
});
