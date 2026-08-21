'use client';

import { useQuery } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { showsOnAssignmentsTab } from '@/lib/mobile/assignmentVisibility';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';

/**
 * "My Jobs" summary strip for the driver assignments screen (Module G).
 *
 * Shows active + completed assignment counts plus the offline-queue pending
 * count, so field staff get an at-a-glance personal status without opening
 * each tab. Shares React Query cache keys with the assignments list, so the
 * active count is free. The completed count reads the same cache the
 * Completed tab fills, so opening Jobs does not fire a second heavy query.
 */
function useCount(
  queryKey: readonly unknown[],
  path: string,
  counts: (a: AssignmentCardType) => boolean = () => true,
  enabled = true,
): number | null {
  const { data } = useQuery<AssignmentCardType[], Error>({
    queryKey,
    queryFn: ({ signal }) => mobileApi.get<AssignmentCardType[]>(path, signal),
    staleTime: 30_000,
    enabled,
    retry: (count, err) => !(err instanceof MobileApiError && err.status === 401) && count < 2,
  });
  return data ? data.filter(counts).length : null;
}

const fmt = (n: number | null): string => (n == null ? '—' : String(n));

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="card flex flex-1 flex-col items-center justify-center p-3">
      <span className={`text-lg font-bold tabular-nums ${tone}`}>{value}</span>
      <span className="crm-caption">{label}</span>
    </div>
  );
}

export default function MyStatsBar() {
  // Same visibility rule as the list below — recovery-lane jobs count on the
  // Recovery tab, not here, or the stat reads higher than the visible cards.
  const active = useCount(['mobile-assignments'], '/api/mobile/assignments', showsOnAssignmentsTab);
  // Completed history is a heavier query — only read it from cache (filled
  // when the driver opens the Completed tab) so the Jobs screen's first paint
  // is a single assignments fetch.
  const completed = useCount(
    ['mobile-assignments', 'completed'],
    '/api/mobile/assignments?completed=1',
    () => true,
    false,
  );
  const { pending } = useOfflineQueue();

  return (
    <div className="flex gap-2 px-4 pt-3">
      <Stat label="Active" value={fmt(active)} tone="text-[var(--color-primary-dark)]" />
      <Stat label="Completed" value={fmt(completed)} tone="text-emerald-600" />
      <Stat label="Queued" value={String(pending)} tone={pending > 0 ? 'text-amber-600' : 'text-neutral-500'} />
    </div>
  );
}
