/**
 * One shared base for the two `QueryClient` instances in this app — the
 * dashboard client (`src/components/providers/QueryProvider.tsx`) and the
 * mobile PWA client (`src/lib/offline/queryPersistence.ts`).
 *
 * Both spread `BASE_QUERY_DEFAULTS` into their `defaultOptions.queries` and
 * override only what genuinely differs for their surface:
 *   - Mobile adds `gcTime` (kept >= `QUERY_CACHE_MAX_AGE_MS` so a restored
 *     cache isn't garbage-collected before it can render) and
 *     `networkMode: 'offlineFirst'` (queries only — mutations keep the
 *     TanStack default `networkMode: 'online'`, see `queryPersistence.ts`
 *     for why).
 *   - The dashboard client uses the base untouched.
 *
 * Keep this the single source of truth for `staleTime` / `retry` /
 * `refetchOnWindowFocus` — do not fork these values per client.
 */

import type { DefaultOptions } from '@tanstack/react-query';

export const BASE_QUERY_DEFAULTS = Object.freeze({
  staleTime: 10_000,
  retry: 1,
  refetchOnWindowFocus: true,
} as const) satisfies NonNullable<DefaultOptions['queries']>;
