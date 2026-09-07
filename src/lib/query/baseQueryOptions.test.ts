import { describe, expect, it } from 'vitest';
import { QUERY_CACHE_MAX_AGE_MS, createMobileQueryClient } from '@/lib/offline/queryPersistence';
import { BASE_QUERY_DEFAULTS } from './baseQueryOptions';
import { createDashboardQueryClient } from './dashboardQueryClient';

describe('BASE_QUERY_DEFAULTS', () => {
  it('is the exact shape both clients are expected to spread', () => {
    expect(BASE_QUERY_DEFAULTS).toEqual({
      staleTime: 10_000,
      retry: 1,
      refetchOnWindowFocus: true,
    });
  });
});

describe('createDashboardQueryClient', () => {
  it('uses the shared base defaults unmodified', () => {
    const client = createDashboardQueryClient();
    expect(client.getDefaultOptions().queries).toEqual({
      staleTime: 10_000,
      retry: 1,
      refetchOnWindowFocus: true,
    });
  });
});

describe('createMobileQueryClient', () => {
  it('spreads the shared base defaults and overrides only gcTime + networkMode', () => {
    const client = createMobileQueryClient();
    expect(client.getDefaultOptions().queries).toEqual({
      staleTime: 10_000,
      retry: 1,
      refetchOnWindowFocus: true,
      gcTime: QUERY_CACHE_MAX_AGE_MS,
      networkMode: 'offlineFirst',
    });
  });

  it('does not give mutations an offlineFirst networkMode (money-touching actions must not double-fire)', () => {
    const client = createMobileQueryClient();
    expect(client.getDefaultOptions().mutations?.networkMode).toBeUndefined();
  });
});
