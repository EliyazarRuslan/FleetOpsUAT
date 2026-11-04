/** @vitest-environment jsdom */
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TREAD_REPLACE_MM, DEFAULT_TYRE_MAX_AGE_YEARS, LEGAL_TREAD_MM } from '@/lib/preopen/types';
import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';

const m = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/mobile/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/mobile/client')>();
  return { ...actual, mobileApi: { ...actual.mobileApi, get: m.get } };
});

import {
  PREOPEN_CONFIG_FALLBACK,
  PREOPEN_CONFIG_QUERY_KEY,
  PREOPEN_CONFIG_STALE_MS,
  usePreopenConfig,
} from './usePreopenConfig';

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const SERVED = { tyreMaxAgeYears: 6, treadReplaceMm: 2.5, legalTreadMm: 1.6, schemaReady: true };

beforeEach(() => {
  vi.clearAllMocks();
  // The hook sets its own retry policy; a zero delay keeps its retries instant here.
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllEnvs();
});

describe('usePreopenConfig', () => {
  it('the fallback is the defaults with the schema not ready', () => {
    expect(PREOPEN_CONFIG_FALLBACK).toEqual({
      tyreMaxAgeYears: DEFAULT_TYRE_MAX_AGE_YEARS,
      treadReplaceMm: DEFAULT_TREAD_REPLACE_MM,
      legalTreadMm: LEGAL_TREAD_MM,
      schemaReady: false,
    });
    expect(PREOPEN_CONFIG_STALE_MS).toBe(60 * 60 * 1000);
  });

  it('returns the fallback while loading, then the served config', async () => {
    m.get.mockResolvedValue(SERVED);
    const { result } = renderHook(() => usePreopenConfig(), { wrapper });
    expect(result.current).toEqual(PREOPEN_CONFIG_FALLBACK);
    await waitFor(() => expect(result.current).toEqual(SERVED));
    expect(m.get).toHaveBeenCalledWith('/api/mobile/pre-open/config', expect.anything());
  });

  it('caches for an hour (staleTime)', async () => {
    m.get.mockResolvedValue(SERVED);
    const { result } = renderHook(() => usePreopenConfig(), { wrapper });
    await waitFor(() => expect(result.current).toEqual(SERVED));
    const query = client.getQueryCache().find({ queryKey: PREOPEN_CONFIG_QUERY_KEY });
    expect((query?.options as { staleTime?: number }).staleTime).toBe(PREOPEN_CONFIG_STALE_MS);
  });

  it('falls back to the defaults when offline', async () => {
    m.get.mockRejectedValue(new MobileNetworkError('Failed to fetch'));
    const { result } = renderHook(() => usePreopenConfig(), { wrapper });
    await waitFor(() => expect(client.getQueryState(PREOPEN_CONFIG_QUERY_KEY)?.status).toBe('error'));
    expect(result.current).toEqual(PREOPEN_CONFIG_FALLBACK);
    expect(m.get).toHaveBeenCalledTimes(3); // two retries, then the fallback stays
  });

  it('does not retry a 404 (flag off server-side) and falls back', async () => {
    m.get.mockRejectedValue(new MobileApiError('Not found', 404));
    const { result } = renderHook(() => usePreopenConfig(), { wrapper });
    await waitFor(() => expect(client.getQueryState(PREOPEN_CONFIG_QUERY_KEY)?.status).toBe('error'));
    expect(result.current).toEqual(PREOPEN_CONFIG_FALLBACK);
    expect(m.get).toHaveBeenCalledTimes(1);
  });

  it('falls back to the defaults on a malformed payload (schema not ready)', async () => {
    m.get.mockResolvedValue({ tyreMaxAgeYears: 'six', schemaReady: 'yes' });
    const { result } = renderHook(() => usePreopenConfig(), { wrapper });
    await waitFor(() => expect(client.getQueryState(PREOPEN_CONFIG_QUERY_KEY)?.status).toBe('error'));
    expect(result.current).toEqual(PREOPEN_CONFIG_FALLBACK);
  });

  it('is disabled with the browser flag off: no request, the fallback', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    const { result } = renderHook(() => usePreopenConfig(), { wrapper });
    expect(result.current).toEqual(PREOPEN_CONFIG_FALLBACK);
    await Promise.resolve();
    expect(m.get).not.toHaveBeenCalled();
    expect(client.getQueryState(PREOPEN_CONFIG_QUERY_KEY)?.fetchStatus).toBe('idle');
  });
});
