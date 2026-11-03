'use client';

import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import { queueSummary } from '@/lib/mobile/statusLanguage';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';

/**
 * Small header sync indicator — one phrase for the phone's queue ("All sent",
 * "2 waiting to send", "1 needs retry", "Offline"), linking to Sync. Reads
 * the shared queue snapshot; never changes the queue.
 */
export default function SyncIndicator() {
  const { online, pending, failed, storageError } = useOfflineQueue();
  const word = queueSummary({ online, pending, failed, storageError });
  return (
    <Link
      href="/m/sync"
      aria-label={`Sync: ${word.label}. ${word.detail}`}
      className="interactive inline-flex min-h-11 items-center rounded-full px-1"
    >
      <StatusBadge tone={word.tone} size="sm">
        {word.label}
      </StatusBadge>
    </Link>
  );
}
