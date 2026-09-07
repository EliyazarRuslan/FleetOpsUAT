// src/lib/mobile/prefetchJobs.ts
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

/** Reuse while fresh — the detailing loader uses the same staleness. */
const STALE_MS = 30_000;

/**
 * Warm the persisted cache with a recovery-lane job's detail record.
 *
 * `prefetchQuery` swallows any rejection internally (it calls `fetchQuery`
 * and discards the error) — a `.catch` chained onto its own returned promise
 * never runs. Logging has to happen inside the queryFn itself, which still
 * has to rethrow so react-query records the attempt as failed.
 */
function prefetchJobDetail(qc: QueryClient, id: string): Promise<void> {
  return qc.prefetchQuery({
    queryKey: ['mobile-recovery-job', id],
    queryFn: async ({ signal }) => {
      try {
        return await mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(id)}`, signal);
      } catch (err) {
        console.warn('[prefetch] job detail failed', id, err);
        throw err;
      }
    },
    staleTime: STALE_MS,
    retry: 0,
  });
}

/**
 * Warm the persisted cache with each active RECOVERY-LANE detailing job's
 * detail record, so the form opens offline even for pool jobs that only the
 * `/recoveries/job/:id` endpoint knows about. That endpoint's query is
 * `WHERE j.time_slot = 'BREAKDOWN'` (see the route) — an ordinary dispatched
 * detailing job (any other timeSlot) has no row there and would only ever
 * 404, so only `timeSlot === 'BREAKDOWN'` cards are worth prefetching.
 * Best-effort: never throws. Runs the prefetches in parallel — independent GETs.
 */
export async function prefetchActiveJobDetails(qc: QueryClient, cards: AssignmentCard[]): Promise<void> {
  const ids = cards.flatMap((c) => (c.type === 'DETAILING' && c.timeSlot === 'BREAKDOWN' ? [c.id] : []));
  await Promise.all(ids.map((id) => prefetchJobDetail(qc, id)));
}

/**
 * Warm the persisted cache with the detailing job behind each REPLICATED
 * recovery-pool item, so the Recoveries Form (`/m/recoveries/job/:sourceJobId`)
 * opens offline. Legacy cases (no `sourceJobId`) open the case detail hub
 * instead and are not covered here. Deduped — the pool can list the same
 * source job more than once. Best-effort: never throws.
 */
export async function prefetchRecoveryPoolJobDetails(
  qc: QueryClient,
  items: { sourceJobId?: string | null }[],
): Promise<void> {
  const ids = Array.from(new Set(items.flatMap((r) => (r.sourceJobId ? [r.sourceJobId] : []))));
  await Promise.all(ids.map((id) => prefetchJobDetail(qc, id)));
}
