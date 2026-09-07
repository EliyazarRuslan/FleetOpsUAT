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
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { cn } from '@/lib/utils';

/** How long the green "Synced" flash stays visible (ms). */
const SYNCED_FLASH_MS = 2500;

/** Shared shell for both the amber (offline/queued) and green (synced) bars. */
const BANNER_CLS =
  'fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 px-4 py-1.5 text-center text-xs font-medium';

/** Inline action inside the banner — sized to stay tappable in the thin bar. */
const BANNER_ACTION_CLS =
  'inline-flex min-h-[44px] items-center rounded-full px-2.5 text-2xs font-semibold disabled:opacity-40';

export default function OfflineBanner() {
  const pathname = usePathname();
  const { online, pending, failed, flush, clear } = useOfflineQueue();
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

  // Redundant on the sync screen itself — its header already carries "Retry
  // all" and the fixed bar would cover it.
  if (pathname?.startsWith('/m/sync')) {
    return null;
  }

  if (!offlineOrQueued && !showSynced) {
    return null;
  }

  if (offlineOrQueued) {
    const attentionSuffix = failed > 0 ? ` · ${failed} need attention` : '';
    const label = !online
      ? `Offline — ${pending} queued, will sync when back online${attentionSuffix}`
      : failed > 0
        ? `${pending} queued${attentionSuffix}`
        : `Syncing ${pending} queued ${pending === 1 ? 'item' : 'items'}…`;

    return (
      <div
        role="status"
        aria-live="polite"
        className={BANNER_CLS}
        style={{ background: 'var(--color-primary-100)', color: 'var(--color-warning)' }}
      >
        <span
          aria-hidden
          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ background: 'var(--color-warning)' }}
        />
        {pending > 0 ? (
          <Link href="/m/sync" aria-label="Open sync screen" className="underline underline-offset-2">
            {label}
          </Link>
        ) : (
          <span>{label}</span>
        )}
        {pending > 0 && (
          <span className="ml-1 flex items-center gap-1">
            <button
              type="button"
              onClick={onRetry}
              disabled={busy || !online}
              className={cn(BANNER_ACTION_CLS, 'border border-current')}
            >
              {busy ? '…' : 'Retry now'}
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={busy}
              className={cn(BANNER_ACTION_CLS, 'underline')}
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
      className={BANNER_CLS}
      style={{ background: 'var(--status-success-bg)', color: 'var(--color-success)' }}
    >
      <span
        aria-hidden
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ background: 'var(--color-success)' }}
      />
      Synced
    </div>
  );
}
