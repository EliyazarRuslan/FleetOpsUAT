'use client';

import { useEffect } from 'react';

/** How long a deleted mark can be brought back. */
export const UNDO_WINDOW_MS = 5000;

/**
 * "Mark 3 deleted · Undo" — a bottom toast with a real button (the app-wide
 * toast only takes links). Auto-hides after {@link UNDO_WINDOW_MS}; the
 * parent forgets the deleted mark when it does.
 */
export default function UndoToast({ message, onUndo, onExpire }: { message: string; onUndo: () => void; onExpire: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onExpire, UNDO_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [message, onExpire]);

  if (!message) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        className="animate-slide-up motion-reduce:animate-none pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg bg-charcoal py-2 pl-4 pr-2 text-mobile-support font-medium text-white shadow-[var(--shadow-overlay)]"
      >
        <span className="flex-1">{message}</span>
        <button
          type="button"
          onClick={onUndo}
          className="interactive h-11 shrink-0 rounded-full px-4 text-mobile-support font-semibold text-[var(--color-primary)]"
        >
          Undo
        </button>
      </div>
    </div>
  );
}
