'use client';

import { useQuery } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';

/**
 * "My Jobs" summary strip for the driver assignments screen (Module G).
 *
 * Shows active + completed assignment counts plus the offline-queue pending
 * count, so field staff get an at-a-glance personal status without opening
 * each tab. Shares React Query cache keys with the assignments list, so the
 * active count is free and only the completed count adds a (cached) fetch.
 */
function useCount(queryKey: readonly unknown[], path: string): number | null {
  const { data } = useQuery<AssignmentCardType[], Error>({
    queryKey,
    queryFn: ({ signal }) => mobileApi.get<AssignmentCardType[]>(path, signal),
    staleTime: 30_000,
    retry: (count, err) => !(err instanceof MobileApiError && err.status === 401) && count < 2,
  });
  return data ? data.length : null;
}

const fmt = (n: number | null): string => (n == null ? '—' : String(n));

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-[var(--color-warm-border)] bg-[#FDFBF8] px-2 py-2">
      <span className={`text-lg font-bold tabular-nums ${tone}`}>{value}</span>
      <span className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">{label}</span>
    </div>
  );
}

export default function MyStatsBar() {
  const active = useCount(['mobile-assignments'], '/api/mobile/assignments');
  const completed = useCount(['mobile-assignments', 'completed'], '/api/mobile/assignments?completed=1');
  const { pending } = useOfflineQueue();

  return (
    <div className="flex gap-2 px-4 pt-3">
      <Stat label="Active" value={fmt(active)} tone="text-[var(--color-primary-dark,#B37A0E)]" />
      <Stat label="Completed" value={fmt(completed)} tone="text-emerald-600" />
      <Stat label="Queued" value={String(pending)} tone={pending > 0 ? 'text-amber-600' : 'text-neutral-500'} />
    </div>
  );
}
