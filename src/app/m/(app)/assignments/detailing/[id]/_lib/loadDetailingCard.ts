// src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.ts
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
 * - Cached data present (fresh or stale) → return it immediately. If it is
 *   STALE and we're online, fire-and-forget an `invalidateQueries` so the
 *   owning list refetches under ITS OWN retry policy on its next render;
 *   we never await that, and never call `fetchQuery` ourselves in this
 *   branch, so a dead link can't touch this key's cached 'success' status.
 * - Nothing cached, offline → `undefined` (nothing more we can do).
 * - Nothing cached, online → `fetchQuery` once (retry: 0) so a genuinely
 *   cold key still resolves the first time this ID is opened.
 */
async function cachedFetch<T>(
  qc: QueryClient,
  key: readonly unknown[],
  fn: (signal: AbortSignal | undefined) => Promise<T>,
): Promise<T | undefined> {
  const cached = qc.getQueryData<T>(key);
  if (cached !== undefined) {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    const dataUpdatedAt = qc.getQueryState(key)?.dataUpdatedAt ?? 0;
    const isStale = Date.now() - dataUpdatedAt >= STALE_MS;
    if (online && isStale) {
      void qc.invalidateQueries({ queryKey: key, refetchType: 'active', exact: true }).catch(console.error);
    }
    return cached;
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
): Promise<{ card: DetailingCard | null; source: CardSource }> {
  const active = await cachedFetch(qc, ACTIVE_KEY, (signal) =>
    mobileApi.get<AssignmentCard[]>('/api/mobile/assignments', signal),
  );
  const fromActive = pickDetailing(active, assignmentId);
  if (fromActive) return { card: fromActive, source: 'active' };

  const completed = await cachedFetch(qc, COMPLETED_KEY, (signal) =>
    mobileApi.get<AssignmentCard[]>('/api/mobile/assignments?completed=1', signal),
  );
  const fromCompleted = pickDetailing(completed, assignmentId);
  if (fromCompleted) return { card: fromCompleted, source: 'completed' };

  const job = await cachedFetch(qc, recoveryJobQueryKey(assignmentId), (signal) =>
    mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(assignmentId)}`, signal),
  );
  return job ? { card: job, source: 'recovery' } : { card: null, source: 'none' };
}
