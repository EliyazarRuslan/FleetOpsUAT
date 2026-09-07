// src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.ts
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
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

/** Resolves and caches a query; a failed fetch with cached data yields the cached data. */
async function cachedFetch<T>(qc: QueryClient, key: readonly unknown[], fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await qc.fetchQuery({ queryKey: key, queryFn: fn, staleTime: STALE_MS, retry: 0 });
  } catch {
    return qc.getQueryData<T>(key);
  }
}

/**
 * Resolve the DetailingCard behind the form THROUGH the React Query cache, so
 * the persisted cache serves it offline. Order: active list → completed list →
 * recovery-lane job endpoint (pool jobs are not on the caller's feed).
 */
export async function loadDetailingCard(
  qc: QueryClient,
  assignmentId: string,
): Promise<{ card: DetailingCard | null; source: CardSource }> {
  const active = await cachedFetch(qc, ACTIVE_KEY, () => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments'));
  const fromActive = pickDetailing(active, assignmentId);
  if (fromActive) return { card: fromActive, source: 'active' };

  const completed = await cachedFetch(qc, COMPLETED_KEY, () => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments?completed=1'));
  const fromCompleted = pickDetailing(completed, assignmentId);
  if (fromCompleted) return { card: fromCompleted, source: 'completed' };

  const job = await cachedFetch(qc, recoveryJobQueryKey(assignmentId), () =>
    mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(assignmentId)}`),
  );
  return job ? { card: job, source: 'recovery' } : { card: null, source: 'none' };
}
