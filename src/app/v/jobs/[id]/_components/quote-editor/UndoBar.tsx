'use client';

import { useEffect, useEffectEvent } from 'react';

export const UNDO_MS = 5000;

interface UndoBarProps {
  /** Description of the removed line ('' for an empty one), or null when nothing to undo. */
  removed: string | null;
  onUndo: () => void;
  onExpire: () => void;
}

/** 5-second "Line removed — Undo" toast. Re-keyed per removal so the timer restarts. */
export default function UndoBar({ removed, onUndo, onExpire }: UndoBarProps) {
  const visible = removed !== null;
  // Effect event: re-renders (typing) never restart the 5-second window.
  const expire = useEffectEvent(onExpire);
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => expire(), UNDO_MS);
    return () => clearTimeout(t);
  }, [visible]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-28 z-30 flex justify-center px-4 lg:bottom-6">
      {visible && (
        <div className="pointer-events-auto flex max-w-md items-center gap-4 rounded-lg bg-charcoal py-2 pl-4 pr-2 text-mobile-support text-cream shadow-[var(--shadow-overlay)]">
          <span className="min-w-0 truncate">Line removed{removed ? ` — ${removed}` : ''}</span>
          <button
            type="button"
            onClick={onUndo}
            className="h-10 shrink-0 rounded-md px-3 font-semibold text-primary transition-colors hover:bg-charcoal-light active:bg-charcoal-dark focus-visible:outline-2 focus-visible:outline-primary"
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
