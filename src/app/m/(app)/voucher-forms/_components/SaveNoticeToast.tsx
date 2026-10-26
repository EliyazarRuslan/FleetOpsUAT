'use client';

import { useEffect } from 'react';

/** Long enough to read a sentence, short enough not to linger (matches FlashToast). */
const AUTO_HIDE_MS = 6000;

/**
 * Bottom toast for a non-blocking save note from the voucher autosave — e.g.
 * "Some changes to signed parts were not saved" when a queued edit reached the
 * server after that leg was signed. Auto-hides; the ✕ dismisses at once.
 */
export default function SaveNoticeToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDismiss, AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex max-w-md items-center gap-3 rounded-md border border-[var(--color-warm-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-mobile-support font-medium text-[var(--status-warning-fg)] shadow-lg"
      >
        <span className="flex-1">{message}</span>
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="interactive shrink-0 px-1 text-sm leading-none">
          ✕
        </button>
      </div>
    </div>
  );
}
