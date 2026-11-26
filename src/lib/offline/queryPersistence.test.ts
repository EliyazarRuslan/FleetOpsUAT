import 'fake-indexeddb/auto';
import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { idbStorage } from './idbStorage';
import {
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE_MS,
  clearPersistedQueries,
  createMobileQueryClient,
  mobileDehydrateOptions,
  shouldPersistQuery,
} from './queryPersistence';

describe('createMobileQueryClient', () => {
  it('keeps cached queries at least as long as the persisted cache maxAge', () => {
    const client = createMobileQueryClient();
    const { gcTime } = client.getDefaultOptions().queries ?? {};
    expect(typeof gcTime).toBe('number');
    expect(gcTime as number).toBeGreaterThanOrEqual(QUERY_CACHE_MAX_AGE_MS);
  });

  it('runs queries offline-first so a dead link still fires once instead of spinning forever', () => {
    const client = createMobileQueryClient();
    expect(client.getDefaultOptions().queries?.networkMode).toBe('offlineFirst');
    expect(client.getDefaultOptions().mutations?.networkMode).toBeUndefined();
  });
});

describe('clearPersistedQueries', () => {
  it('removes the persisted cache entry', async () => {
    await idbStorage.setItem(QUERY_CACHE_KEY, '{"stale":true}');
    await clearPersistedQueries();
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
  });
});

describe('shouldPersistQuery', () => {
  function successQuery(key: readonly unknown[]) {
    const client = new QueryClient();
    client.setQueryData(key, { ok: true });
    return client.getQueryCache().find({ queryKey: key, exact: true })!;
  }

  it('persists successful allowlisted queries', () => {
    expect(shouldPersistQuery(successQuery(['mobile-assignments']))).toBe(true);
    expect(shouldPersistQuery(successQuery(['mobile-recovery', 'abc']))).toBe(true);
    expect(shouldPersistQuery(successQuery(['mobile-recovery-job', 'j1']))).toBe(true);
    expect(shouldPersistQuery(successQuery(['mobile-charges', 'ALL']))).toBe(true);
    expect(shouldPersistQuery(successQuery(['mobile-fleet-plates']))).toBe(true);
  });

  it("persists a job's voucher ref, so the job's marking block survives a reload", () => {
    expect(shouldPersistQuery(successQuery(['mobile-job-voucher', '77', 'exchange']))).toBe(true);
  });

  it("persists a voucher's saved condition and prefill, so the drawing keeps its marks after an offline reload", () => {
    expect(shouldPersistQuery(successQuery(['mobile-voucher-conditions', '7']))).toBe(true);
    expect(shouldPersistQuery(successQuery(['mobile-voucher-prefill', '7']))).toBe(true);
  });

  it('never persists customer plate lookups or the earnings statement', () => {
    expect(shouldPersistQuery(successQuery(['mobile-vehicle-lookup', 'SKA1']))).toBe(false);
    expect(shouldPersistQuery(successQuery(['mobile-job-statement', '2026-09-01', '2026-09-07']))).toBe(false);
  });

  it('never persists a query that has not succeeded', () => {
    const client = new QueryClient();
    const pending = client
      .getQueryCache()
      .build<unknown, Error, unknown, QueryKey>(client, { queryKey: ['mobile-assignments', 'pending'] });
    expect(shouldPersistQuery(pending)).toBe(false);
  });

  it('never persists mutations', () => {
    expect(mobileDehydrateOptions.shouldDehydrateMutation?.({} as never)).toBe(false);
  });
});
