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
  const { online, pending, flush, clear } = useOfflineQueue();
  const [showSynced, setShowSynced] = useState(false);
  const [busy, setBusy] = useState(false);
  const prevPending = useRef(0);

  const onRetry = async () => {
    setBusy(true);
    try { await flush(); } finally { setBusy(false); }
  };
  const onClear = async () => {
    if (!window.confirm('Discard all queued submissions? This cannot be undone.')) return;
    setBusy(true);
    try { await clear(); } finally { setBusy(false); }
  };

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
        <span>{label}</span>
        {pending > 0 && (
          <span className="ml-1 flex items-center gap-1">
            <button
              type="button"
              onClick={onRetry}
              disabled={busy || !online}
              className="rounded-full border border-current px-2 py-0.5 text-[11px] font-semibold disabled:opacity-40"
            >
              {busy ? '…' : 'Retry now'}
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={busy}
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold underline disabled:opacity-40"
            >
              Clear
            </button>
          </span>
        )}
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
