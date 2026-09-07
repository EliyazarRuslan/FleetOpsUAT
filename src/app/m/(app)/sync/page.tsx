'use client';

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
 * item with 401 (the 30-day token expired while work was queued). Logging out
 * keeps the queue — items send after the runner signs in again.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SyncPage() {
  const router = useRouter();
  const { logout } = useMobileAuth();
  const { online, items, pending, failed, flush, retryItem, discardItem } = useOfflineQueue();
  const sessionExpired = items.some((i) => i.lastStatus === 401);

  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader
        title="Sync"
        subtitle={
          online
            ? `${pending} waiting${failed ? ` · ${failed} need attention` : ''}`
            : 'Offline — will sync when back online'
        }
        leading={<MobileBackButton onClick={() => router.back()} label="Go back" />}
        actions={
          pending > 0 ? (
            <Button size="sm" variant="primary" disabled={!online} onClick={() => void flush()}>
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
          <ul className="flex flex-col gap-3">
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
