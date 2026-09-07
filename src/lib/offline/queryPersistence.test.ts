import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { idbStorage } from './idbStorage';
import {
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE_MS,
  clearPersistedQueries,
  createMobileQueryClient,
} from './queryPersistence';

describe('createMobileQueryClient', () => {
  it('keeps cached queries at least as long as the persisted cache maxAge', () => {
    const client = createMobileQueryClient();
    const { gcTime } = client.getDefaultOptions().queries ?? {};
    expect(typeof gcTime).toBe('number');
    expect(gcTime as number).toBeGreaterThanOrEqual(QUERY_CACHE_MAX_AGE_MS);
  });

  it('runs queries AND mutations offline-first so cached data renders and mutationFns are not paused', () => {
    const client = createMobileQueryClient();
    expect(client.getDefaultOptions().queries?.networkMode).toBe('offlineFirst');
    expect(client.getDefaultOptions().mutations?.networkMode).toBe('offlineFirst');
  });
});

describe('clearPersistedQueries', () => {
  it('removes the persisted cache entry', async () => {
    await idbStorage.setItem(QUERY_CACHE_KEY, '{"stale":true}');
    await clearPersistedQueries();
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
  });
});
