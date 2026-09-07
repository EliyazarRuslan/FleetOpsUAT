'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import QueuedItemRow from './_components/QueuedItemRow';

/**
 * Sync — everything captured on this phone that has not reached the server.
 *
 * Lists the IndexedDB offline queue oldest-first with per-item Retry / Discard,
 * a bulk "Retry all", and a re-login prompt when the server has rejected an
 * item with 401/403 (the token expired or was revoked while work was queued).
 * Logging out keeps the queue — items send after the runner signs in again.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SyncPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const queue = useOfflineQueue();
  const { online, items, pending, failed, flush, retryItem, discardItem } = queue;
  const [retryAllBusy, setRetryAllBusy] = useState(false);
  const sessionExpired = items.some((i) => i.lastStatus === 401 || i.lastStatus === 403);

  // `retryAll` is landing on the hook separately (owned elsewhere) — use it
  // once present, falling back to `flush()` in the meantime.
  const retryAll =
    'retryAll' in queue &&
    typeof (queue as unknown as { retryAll?: unknown }).retryAll === 'function'
      ? (queue as unknown as { retryAll: () => Promise<{ sent: number; failed: number }> }).retryAll
      : flush;

  const handleRetryAll = async () => {
    setRetryAllBusy(true);
    try {
      await retryAll();
    } finally {
      setRetryAllBusy(false);
    }
  };

  const subtitle =
    pending === 0
      ? undefined
      : online
        ? failed > 0
          ? `${pending - failed} waiting · ${failed} need attention`
          : `${pending} waiting`
        : `Offline — ${pending} queued, will sync when back online`;

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Sync"
        subtitle={subtitle}
        leading={<MobileBackButton onClick={() => router.back()} label="Go back" />}
        actions={
          pending > 0 ? (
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
      {sessionExpired && (
        <div className="mx-4 mt-3 rounded-lg border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] p-3 text-sm">
          <p className="font-semibold text-[var(--color-danger)]">Session expired</p>
          <p className="mt-0.5 text-neutral-700">
            Sign in again — queued items stay on this phone and send after you log in.
          </p>
          <Button
            size="sm"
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
        {items.length === 0 ? (
          <EmptyState
            tone="success"
            title="Everything is synced"
            description="Nothing is waiting on this phone."
          />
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
