'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner, TableRowSkeleton, MobileCardSkeleton } from './skeletons';
import { sectionErrorMessageOnFailure } from './sectionError';
import ActiveSessionsList, { type ActiveSession } from './ActiveSessionsList';

/** Live-updating list of users currently logged in and active. */
export default function ActiveSessionsSection() {
  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: ActiveSession[]; error?: string }>({
    queryKey: ['active-sessions'],
    queryFn: async () => {
      const res = await fetch('/api/settings/active-sessions');
      if (!res.ok) throw new Error('Failed to load active sessions');
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const sessions = data?.data ?? [];
  const errorMsg = sectionErrorMessageOnFailure({ isError, error, data }, 'Failed to load active sessions');
  const onlineCount = sessions.filter((s) => s.presence === 'online').length;

  return (
    <SettingsSection
      eyebrow="Activity"
      title="Active Sessions"
      description="Users who have been active in the last 30 minutes. Online means active within the last 5 minutes. Refreshes automatically."
      actions={
        !errorMsg && !(isLoading && !data) ? (
          <span className="text-xs text-neutral-500 shrink-0">
            {onlineCount} online · {sessions.length} active
          </span>
        ) : undefined
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading active sessions">
            {Array.from({ length: 5 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={5} />
            ))}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading active sessions">
            {Array.from({ length: 4 }).map((_, i) => (
              <MobileCardSkeleton key={i} />
            ))}
          </div>
        </div>
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No one is active right now"
          description="Users appear here while they are logged in and using the system. The list updates automatically."
        />
      ) : (
        <ActiveSessionsList sessions={sessions} />
      )}
    </SettingsSection>
  );
}
