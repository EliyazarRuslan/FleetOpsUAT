'use client';

/**
 * Slim connectivity banner for the mobile shell (Module G).
 *
 * Shows an amber bar while offline or while items are queued, and flashes a
 * green "Synced" confirmation after a flush drains the queue. Sits fixed at
 * the top of the mobile layout so field staff always know whether their
 * submissions have landed.
 */

import { useEffect, useRef, useState } from 'react';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';

/** How long the green "Synced" flash stays visible (ms). */
const SYNCED_FLASH_MS = 2500;

export default function OfflineBanner() {
  const { online, pending } = useOfflineQueue();
  const [showSynced, setShowSynced] = useState(false);
  const prevPending = useRef(0);

  // Flash "Synced" when the queue transitions from non-empty to empty.
  useEffect(() => {
    if (prevPending.current > 0 && pending === 0 && online) {
      setShowSynced(true);
      const timer = window.setTimeout(() => setShowSynced(false), SYNCED_FLASH_MS);
      prevPending.current = pending;
      return () => window.clearTimeout(timer);
    }
    prevPending.current = pending;
  }, [pending, online]);

  const offlineOrQueued = !online || pending > 0;

  if (!offlineOrQueued && !showSynced) {
    return null;
  }

  if (offlineOrQueued) {
    const label = !online
      ? `Offline — ${pending} queued, will sync when back online`
      : `Syncing ${pending} queued ${pending === 1 ? 'item' : 'items'}…`;

    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 px-4 py-1.5 text-center text-xs font-medium"
        style={{ background: '#FDEBC2', color: '#92400E' }}
      >
        <span
          aria-hidden
          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: '#92400E' }}
        />
        {label}
      </div>
    );
  }

  // Post-flush success flash.
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 px-4 py-1.5 text-center text-xs font-medium"
      style={{ background: '#DCFCE7', color: '#15803D' }}
    >
      <span
        aria-hidden
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ background: '#15803D' }}
      />
      Synced
    </div>
  );
}
