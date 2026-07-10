'use client';

interface SaveBarProps {
  /** Number of pending field edits (auto-save flushes them shortly). */
  count: number;
  saving: boolean;
  /** Retained for API compatibility — auto-save made the buttons obsolete. */
  onSave?: () => void;
  onDiscard?: () => void;
}

/**
 * Passive auto-save indicator for staged-edit surfaces. Edits persist
 * automatically (useStagedEdits debounce); this pill only surfaces the
 * in-flight state so users know their change is being written. Hidden while
 * clean. The old Save/Discard buttons are gone — saving needs no user action.
 */
export default function SaveBar({ count, saving }: SaveBarProps) {
  if (count === 0 && !saving) return null;

  return (
    <div
      className="animate-slide-up fixed right-4 z-40 flex items-center gap-2 rounded-full border border-[var(--color-primary)]/30 bg-white/95 px-4 py-2 shadow-[0_18px_45px_rgba(28,28,30,0.16)] backdrop-blur supports-[backdrop-filter]:bg-white/85 sm:right-20"
      style={{
        bottom: 'calc(var(--floating-bubble-gap) + env(safe-area-inset-bottom, 0px))',
      }}
      role="status"
      aria-live="polite"
    >
      <span
        className={`size-2 shrink-0 rounded-full bg-[var(--color-primary)] shadow-[0_0_0_4px_rgba(245,166,35,0.16)] ${saving ? 'animate-pulse' : ''}`}
        aria-hidden="true"
      />
      <span className="text-xs font-semibold text-[var(--color-primary-accessible)]">
        {saving ? 'Saving…' : 'Auto-saving…'}
      </span>
    </div>
  );
}
