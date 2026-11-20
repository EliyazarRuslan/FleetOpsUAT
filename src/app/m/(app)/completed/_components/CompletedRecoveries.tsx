'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { RecoveryListItem } from '@/components/mobile/RecoveryRow';
import { MobileApiError } from '@/lib/mobile/client';
import { recoveryDetailRoute, recoveryJobFormRoute, type CompletedSegment } from '@/lib/mobile/routes';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import RecoveryListSection from '../../recoveries/_components/RecoveryListSection';
import { recoveryListQuery } from '../../recoveries/_lib/recoveryListQuery';
import CompletedShell from './CompletedShell';

/**
 * Recovery segment — recoveries finished in the last 60 days, in the order
 * the server returns them (same feed and cache key as the Recovery screen's
 * Completed tab had). Rows open directly: replicated recovery-lane cases open
 * the Recovery Form on the source job, legacy cases the case detail hub.
 * Nothing here can be accepted or decided.
 */
export default function CompletedRecoveries({ onSegment }: { onSegment: (segment: CompletedSegment) => void }) {
  const router = useRouter();
  const { online } = useOfflineQueue();
  const query = useQuery<RecoveryListItem[], Error>(recoveryListQuery(true));
  const { refetch } = query;

  const handleRefresh = useCallback(() => { void refetch(); }, [refetch]);
  const openRecovery = useCallback(
    (r: RecoveryListItem) => {
      router.push(r.sourceJobId ? recoveryJobFormRoute(r.sourceJobId) : recoveryDetailRoute(r.id));
    },
    [router],
  );

  return (
    <CompletedShell
      segment="recovery"
      onSegment={onSegment}
      refreshLabel="Refresh completed recoveries"
      onRefresh={handleRefresh}
      isFetching={query.isFetching}
      isLoading={query.isLoading}
      unauthorized={query.isError && query.error instanceof MobileApiError && query.error.status === 401}
    >
      <RecoveryListSection
        current={query}
        displayed={query.data ?? []}
        tab="completed"
        online={online}
        onOpen={openRecovery}
      />
    </CompletedShell>
  );
}
