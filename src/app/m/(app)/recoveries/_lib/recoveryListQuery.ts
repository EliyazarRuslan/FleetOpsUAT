import type { RecoveryListItem } from '@/components/mobile/RecoveryRow';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';

/**
 * Query options for the pool (active — Recovery screen) or the archive
 * (completed — Completed jobs screen). Keys and URLs are load-bearing: the
 * persisted offline cache is keyed on them.
 */
export const recoveryListQuery = (completed: boolean) => ({
  queryKey: completed ? (['mobile-recoveries', 'completed'] as const) : (['mobile-recoveries'] as const),
  queryFn: ({ signal }: { signal?: AbortSignal }) =>
    mobileApi.get<RecoveryListItem[]>(
      completed ? '/api/mobile/recoveries?completed=1' : '/api/mobile/recoveries',
      signal,
    ),
  staleTime: 30_000,
  retry: (count: number, err: Error) =>
    !(err instanceof MobileApiError && err.status === 401) && count < 2,
});
