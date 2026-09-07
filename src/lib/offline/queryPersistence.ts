/**
 * React Query persistence config for the mobile PWA (Module G — offline phase 1).
 *
 * Pure values + a QueryClient factory; the React wiring lives in
 * `src/components/providers/MobileQueryProvider.tsx`.
 *
 * Why offlineFirst: with TanStack's default `networkMode: 'online'`, a query
 * with no cached data shows a spinner forever while the phone reports
 * offline, and a mutation is PAUSED — its mutationFn never runs, so the
 * form-level "enqueue when offline" branches are unreachable. `offlineFirst`
 * fires the function once (so our own fetch error handling decides what to
 * do) and only then pauses retries.
 */

import { QueryClient } from '@tanstack/react-query';
import { idbStorage } from './idbStorage';

/** Storage key under which the dehydrated cache is written. */
export const QUERY_CACHE_KEY = 'fleetops-mobile-rq';

/** Bump when the shape of cached API payloads changes incompatibly. */
export const QUERY_CACHE_BUSTER = 'v1';

/** How long a persisted cache is trusted before being discarded (24 h). */
export const QUERY_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function createMobileQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        // Must be >= QUERY_CACHE_MAX_AGE_MS, otherwise restored queries are
        // garbage-collected (default 5 min) before they can be shown.
        gcTime: QUERY_CACHE_MAX_AGE_MS,
        retry: 1,
        refetchOnWindowFocus: true,
        networkMode: 'offlineFirst',
      },
      mutations: {
        networkMode: 'offlineFirst',
      },
    },
  });
}

/** Drops the persisted cache — call on logout / new session. */
export function clearPersistedQueries(): Promise<void> {
  return idbStorage.removeItem(QUERY_CACHE_KEY);
}
