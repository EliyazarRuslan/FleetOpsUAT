/**
 * React Query persistence config for the mobile PWA (Module G — offline phase 1).
 *
 * Pure values + a QueryClient factory; the React wiring lives in
 * `src/components/providers/MobileQueryProvider.tsx`.
 *
 * Why offlineFirst (queries only): with TanStack's default
 * `networkMode: 'online'`, a query with no cached data shows a spinner
 * forever while the phone reports offline. `offlineFirst` fires the query
 * function once (so our own fetch error handling decides what to do) and
 * only then pauses retries.
 *
 * Mutations deliberately keep the default `networkMode: 'online'` here: ~14
 * mobile mutations call `mobileApi.post` directly with no enqueue branch,
 * and TanStack's paused-then-auto-resume behaviour is what protects those
 * money-touching actions from firing twice or out of order. The one
 * mutation that needs to run through immediately while offline
 * (`useBreakdownReport`, which owns its own IndexedDB enqueue branch) opts
 * into `networkMode: 'offlineFirst'` locally, on its own `useMutation` call.
 */

import { QueryClient, type DehydrateOptions, type Query } from '@tanstack/react-query';
import { BASE_QUERY_DEFAULTS } from '@/lib/query/baseQueryOptions';
import { idbStorage } from './idbStorage';

/** Storage key under which the dehydrated cache is written. */
export const QUERY_CACHE_KEY = 'fleetops-mobile-rq';

/** Bump when the shape of cached API payloads changes — a persisted cache
 *  from an older build is discarded on restore instead of feeding forms
 *  cards that lack the new fields. Bumps:
 *   v2 (2026-09-29) — DetailingCard gained lastServicingMileage /
 *      nextServicingMileage / lastServicingDate / currentMileage; cards
 *      cached before that deploy made the Start gate read "No service record".
 *   v3 (2026-09-30) — DetailingCard gained the replacement's service record and
 *      its HANDOVER/RETURN dashboard-check state.
 *   v4 (2026-10-01) — DetailingCard gained customerReadVisitSeqs /
 *      replacementStartVisitSeqs (per-visit reading state).
 *   v5 (2026-10-02) — DetailingCard gained actionTaken.
 *   v6 (2026-10-06) — completed-tab DetailingCard gained effectiveReport
 *      (this CCR's filed report + amendable flag for "Amend claim").
 *   v7 (2026-10-07) — DetailingCard gained replacementKeptThisVisit and
 *      MobileWorkshopPair gained replacementKept ("Replacement stays with
 *      customer" on the Ready To Return leg).
 *   v8 (2026-10-14) — DetailingCard gained earlyJob (Early Job $25 state,
 *      Depart stamp) — a stale card would hide the badge and Depart.
 *   v9 (2026-10-21) — DetailingCard gained vehicleType,
 *      replacementVehicleType and userEmail (vehicle condition prefill).
 *   v10 (2026-11-17) — VehicleVoucherForm gained pdfCurrent (whether the
 *      stored PDF shows every signature); the phone holds the customer copy
 *      until it is true.
 *  Not a bump (2026-11-20) — `mobile-job-voucher` joined the persisted
 *      allowlist (a job's voucher ref: id, number, form, status — no PII), so
 *      the job's marking block opens offline after a reload. A new key; no
 *      cached payload changed shape.
 *  Not a bump (2026-11-26) — `mobile-voucher-conditions` and
 *      `mobile-voucher-prefill` joined the allowlist: a voucher's saved
 *      condition (marks, baseline, readings, photo paths) and its prefill
 *      (plate, model, diagram, customer email — already on the persisted job
 *      card) survive a reload, so a CCR who restarts the app offline still
 *      sees the marks already on the server under their own unsent drafts.
 *      New keys; no cached payload changed shape.
 *   v11 — DetailingCard gained the office agreement number and status. */
export const QUERY_CACHE_BUSTER = 'v11';

/** How long a persisted cache is trusted before being discarded (24 h). */
export const QUERY_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * First key segment of every query that should survive a cold start.
 * Anything not listed stays in memory only. Keep this an allowlist: new
 * queries default to NOT being written to disk (some payloads carry
 * customer PII or the runner's earnings).
 */
export const PERSISTED_QUERY_KEY_PREFIXES: readonly string[] = [
  'mobile-assignments',
  'mobile-form-rules',
  'mobile-recoveries',
  'mobile-recovery',
  'mobile-recovery-fallback',
  'mobile-recovery-job',
  'mobile-claims',
  'mobile-srt-lead',
  'mobile-srt-roster',
  'mobile-workshops',
  'mobile-job-types',
  'mobile-tow-vendors',
  'mobile-voucher-forms',
  'mobile-voucher-form',
  'mobile-rental-vehicles',
  'mobile-fleet-plates',
  'mobile-lta',
  'mobile-charges',
  'mobile-vouchers',
  'mobile-job-voucher',
  'mobile-voucher-conditions',
  'mobile-voucher-prefill',
  // The job's rental agreement (sign screen), so it opens offline once prefetched.
  'mobile-agreement-signing',
];

/** Persist only settled, successful queries on the allowlist. */
export function shouldPersistQuery(query: Query): boolean {
  if (query.state.status !== 'success') return false;
  const head = query.queryKey[0];
  return typeof head === 'string' && PERSISTED_QUERY_KEY_PREFIXES.includes(head);
}

/** Dehydrate options handed to the persister. */
export const mobileDehydrateOptions: DehydrateOptions = {
  shouldDehydrateQuery: shouldPersistQuery,
  // Writes are owned by the IndexedDB offline queue, never by the mutation cache.
  shouldDehydrateMutation: () => false,
};

export function createMobileQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        ...BASE_QUERY_DEFAULTS,
        // Must be >= QUERY_CACHE_MAX_AGE_MS, otherwise restored queries are
        // garbage-collected (default 5 min) before they can be shown.
        gcTime: QUERY_CACHE_MAX_AGE_MS,
        networkMode: 'offlineFirst',
      },
    },
  });
}

/**
 * Drops the persisted cache. Call AFTER `queryClient.clear()` (memory first,
 * then disk) on logout / new session — otherwise the still-populated cache
 * is re-persisted on the next cache event.
 */
export function clearPersistedQueries(): Promise<void> {
  return idbStorage.removeItem(QUERY_CACHE_KEY);
}
