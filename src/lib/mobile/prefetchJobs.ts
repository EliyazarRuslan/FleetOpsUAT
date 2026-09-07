// src/lib/mobile/prefetchJobs.ts
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import type { AssignmentCard, DetailingCard } from '@/lib/mobile/types';

/** Reuse while fresh — the detailing loader uses the same staleness. */
const STALE_MS = 30_000;

/**
 * Warm the persisted cache with each active detailing job's detail record so
 * the form opens offline even for recovery-lane jobs that only the
 * `/recoveries/job/:id` endpoint knows. Best-effort: failures are logged,
 * never thrown. Runs the prefetches in parallel — they are independent GETs.
 */
export async function prefetchActiveJobDetails(qc: QueryClient, cards: AssignmentCard[]): Promise<void> {
  const ids = cards.flatMap((c) => (c.type === 'DETAILING' ? [c.id] : []));
  await Promise.all(
    ids.map((id) =>
      qc
        .prefetchQuery({
          queryKey: ['mobile-recovery-job', id],
          queryFn: () => mobileApi.get<DetailingCard>(`/api/mobile/recoveries/job/${encodeURIComponent(id)}`),
          staleTime: STALE_MS,
          retry: 0,
        })
        .catch((err: unknown) => console.warn('[prefetch] job detail failed', id, err)),
    ),
  );
}
