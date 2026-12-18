// src/app/m/(app)/assignments/detailing/_lib/loadDetailingCard.ts
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

export const ACTIVE_KEY = ['mobile-assignments'] as const;
export const COMPLETED_KEY = ['mobile-assignments', 'completed'] as const;
export const recoveryJobQueryKey = (id: string) => ['mobile-recovery-job', id] as const;

/** 30 s — matches the list screens so a fresh cache entry is reused, not refetched. */
const STALE_MS = 30_000;

export type CardSource = 'active' | 'completed' | 'recovery' | 'none';

function pickDetailing(list: AssignmentCard[] | undefined, id: string): DetailingCard | undefined {
  return list?.find((a): a is DetailingCard => a.type === 'DETAILING' && a.id === id);
}

/**
 * Resolves a query THROUGH the cache without ever flipping a SHARED key's
 * state to 'error'. `active`/`completed`/the recovery-job key are the SAME
 * keys the Jobs list and card screens subscribe to via their own
 * `useQuery` — those own the retry/error UI for their key, so this loader
 * (an imperative peek used by a form's prefill) must never write an error
 * state onto them itself. A 401 is the one exception: it is rethrown so the
 * caller can bounce to login instead of quietly showing a dead session's
 * stale data.
 *
 * - Cached data present and FRESH (younger than 30 s, not marked changed by
 *   {@link markJobCardsChanged}) → return it immediately.
 * - Cached data present but STALE or marked changed, online → fetch it again
 *   directly (outside the query, so a dead link never writes 'error' onto the
 *   shared key) and store the result; on any failure but a 401 serve the
 *   cached value. Without this the form reopened from an old copy: Collected
 *   pressed, Open voucher, Back to job → the job asked for Collected again.
 * - Cached data present, offline → serve it, no network.
 * - Nothing cached, offline → `undefined` (nothing more we can do).
 * - Nothing cached, online → `fetchQuery` once (retry: 0) so a genuinely
 *   cold key still resolves the first time this ID is opened.
 */
async function cachedFetch<T>(
  qc: QueryClient,
  key: readonly unknown[],
  live: AbortSignal | undefined,
  fn: (signal: AbortSignal | undefined) => Promise<T>,
): Promise<T | undefined> {
  // Live checks bypass the freshness window. Never apply a stale fallback to an open form.
  if (live) {
    if (live.aborted || !navigator.onLine || document.hidden) return undefined;
    const fresh = await fn(live);
    if (!live.aborted) qc.setQueryData(key, fresh);
    return fresh;
  }
  const cached = qc.getQueryData<T>(key);
  if (cached !== undefined) {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    const state = qc.getQueryState(key);
    const isStale = state?.isInvalidated === true || Date.now() - (state?.dataUpdatedAt ?? 0) >= STALE_MS;
    if (!online || !isStale) return cached;
    try {
      const fresh = await fn(undefined);
      qc.setQueryData(key, fresh);
      return fresh;
    } catch (err) {
      if (err instanceof MobileApiError && err.status === 401) throw err;
      console.error('[detailing form] could not refresh the job, using the saved copy:', err);
      return cached;
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return undefined;
  }

  try {
    // retry: 0 is deliberate, not a shortcut to "fix" later. This is an
    // imperative peek used by a form's prefill, not a rendered `useQuery` —
    // the client default (`createMobileQueryClient`'s retry: 1) is fine
    // there, but a BARE `new QueryClient()` (used by several tests here,
    // deliberately, to avoid a persistence dependency) falls back to
    // react-query's own default of 3 retries with real exponential backoff,
    // which would make every rejected-fetch test in this file slow/flaky
    // for no correctness benefit — a failed peek already falls back to
    // `getQueryData` below, and the list screens retry the SAME key with
    // their own policy the next time they render it.
    return await qc.fetchQuery({ queryKey: key, queryFn: ({ signal }) => fn(signal), staleTime: STALE_MS, retry: 0 });
  } catch (err) {
    if (err instanceof MobileApiError && err.status === 401) throw err;
    return qc.getQueryData<T>(key);
  }
}

/**
 * Mark the cached copies of a job's card as changed — call when leaving the
 * job form, which may have saved, pressed Collected / Return, filed, … since
 * they were fetched. Nothing refetches now (refetchType 'none'); the next open
 * of the form, or the next Jobs list render, reads it again from the server.
 */
export function markJobCardsChanged(qc: QueryClient, assignmentId: string): void {
  for (const queryKey of [ACTIVE_KEY, COMPLETED_KEY, recoveryJobQueryKey(assignmentId)]) {
    void qc.invalidateQueries({ queryKey, exact: true, refetchType: 'none' }).catch(console.error);
  }
}

// A full reload skips unmount cleanup. Keep the offline snapshot usable and
// invalidate after the patch so an online reopen still fetches the latest visit.
export function cacheVisitStart(qc: QueryClient, assignmentId: string, attendedBy: string): void {
  qc.setQueryData<AssignmentCard[]>(ACTIVE_KEY, cards => cards?.map(card =>
    card.type === 'DETAILING' && card.id === assignmentId ? { ...card, visitStarted: true, attendedBy } : card,
  ));
  markJobCardsChanged(qc, assignmentId);
}

/**
 * Resolve the DetailingCard behind the form THROUGH the React Query cache, so
 * the persisted cache serves it offline. Order: active list → completed list →
 * recovery-lane job endpoint (pool jobs are not on the caller's feed).
 *
 * Throws `MobileApiError` on a 401 — the session is gone, not merely
 * offline; the caller (the form's `prefill`) should redirect to login rather
 * than fall back to a stale card.
 */
export async function loadDetailingCard(
  qc: QueryClient,
  assignmentId: string,
  live?: AbortSignal,
): Promise<{ card: DetailingCard | null; source: CardSource }> {
  const active = await cachedFetch(qc, ACTIVE_KEY, live, (signal) =>
    mobileApi.get<AssignmentCard[]>('/api/mobile/assignments', signal),
  );
  const fromActive = pickDetailing(active, assignmentId);
  if (fromActive) return { card: fromActive, source: 'active' };

  const completed = await cachedFetch(qc, COMPLETED_KEY, live, (signal) =>
    mobileApi.get<AssignmentCard[]>('/api/mobile/assignments?completed=1', signal),
  );
  const fromCompleted = pickDetailing(completed, assignmentId);
  if (fromCompleted) return { card: fromCompleted, source: 'completed' };

  const job = await cachedFetch(qc, recoveryJobQueryKey(assignmentId), live, (signal) =>
    mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(assignmentId)}`, signal),
  );
  return job ? { card: job, source: 'recovery' } : { card: null, source: 'none' };
}
