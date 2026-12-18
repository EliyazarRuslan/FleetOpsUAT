'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { legacyQueuedCount } from '@/lib/offline/queue';
import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { CHECK_IN_KIND, START_KIND } from '@/lib/offline/jobStart';
import { isDeadEndConflict, syncSubtitle } from '@/lib/mobile/syncRecovery';
import QueuedItemRow from './_components/QueuedItemRow';
import { QueueRecoveryNotice, SyncedEmptyState } from './_components/QueueRecoveryNotice';

/**
 * Sync — everything captured on this phone that has not reached the server.
 *
 * Lists the IndexedDB offline queue oldest-first with per-item Retry / Discard,
 * a bulk "Retry all", and a re-login prompt when the server has rejected an
 * item with 401/403 (the token expired or was revoked while work was queued).
 * Logging out keeps the queue — items send after the runner signs in again.
 *
 * A 403 on a queued job check-in/start item is excluded from that prompt —
 * it means "not the assigned SRT for this job", not an expired session (see
 * `QueuedItemRow.tsx`'s `describeFailure`).
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SyncPage() {
  const router = useRouter();
  const { data: legacyCount = 0 } = useQuery({
    queryKey: ['mobile-legacy-queue-count'],
    queryFn: legacyQueuedCount,
    refetchInterval: 5000,
  });
  const { logout } = useMobileAuth();
  const { online, items, pending, failed, storageError, retryAll, retryItem, discardItem } =
    useOfflineQueue();
  const [retryAllBusy, setRetryAllBusy] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const sessionExpired = items.some(
    (i) => i.lastStatus === 401 || (i.lastStatus === 403 && i.kind !== CHECK_IN_KIND && i.kind !== START_KIND),
  );

  const handleRetryAll = async () => {
    setRetryAllBusy(true);
    setPageError(null);
    try {
      const result = await retryAll();
      if (result.sent === 0 && result.failed === 0) {
        setPageError('Nothing could be sent right now — will keep trying');
      } else if (result.failed > 0 && result.sent === 0) {
        setPageError(`Still failing — ${result.failed} item${result.failed === 1 ? '' : 's'}`);
      }
    } catch (err) {
      console.error('[sync] retry all failed', err);
      setPageError('Could not retry — try again.');
    } finally {
      setRetryAllBusy(false);
    }
  };

  const discardOnly = items.filter(isDeadEndConflict).length;
  const retryable = pending - discardOnly;
  const subtitle = syncSubtitle({ online, pending: retryable, failed: failed - discardOnly });

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Sync"
        subtitle={subtitle}
        leading={<MobileBackButton onClick={() => router.back()} label="Go back" />}
        actions={
          retryable > 0 ? (
            <Button
              size="sm"
              variant="primary"
              disabled={!online || retryAllBusy}
              loading={retryAllBusy}
              onClick={() => void handleRetryAll()}
            >
              Retry all
            </Button>
          ) : undefined
        }
      />
      <QueueRecoveryNotice count={legacyCount} />
      {pageError && <p role="alert" className="px-4 pt-2 text-mobile-support text-[var(--color-danger)]">{pageError}</p>}
      {sessionExpired && (
        <div className="mx-4 mt-3 rounded-lg border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] p-3 text-mobile-support">
          <p className="font-semibold text-[var(--color-danger)]">Session expired</p>
          <p className="mt-0.5 text-neutral-700">
            Sign in again — queued items stay on this phone and send after you log in.
          </p>
          <Button
            size="md"
            variant="danger"
            className="mt-2"
            onClick={() => {
              logout();
              router.replace('/m/login');
            }}
          >
            Sign in again
          </Button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {storageError ? (
          <EmptyState
            tone="error"
            title="Can't read the offline queue"
            description="This phone's offline storage is unavailable, so pending items can't be listed. Don't assume your work was sent — reopen the app, and tell the office if this persists."
          />
        ) : items.length === 0 ? (
          <SyncedEmptyState legacyCount={legacyCount} />
        ) : (
          <ul aria-label="Queued items" className="flex flex-col gap-3">
            {items.map((item) => (
              <QueuedItemRow
                key={item.id}
                item={item}
                online={online}
                onRetry={retryItem}
                onDiscard={discardItem}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
