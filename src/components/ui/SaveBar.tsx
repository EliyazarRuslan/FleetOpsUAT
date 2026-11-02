'use client';

interface SaveBarProps {
  /** Number of pending field edits (auto-save flushes them shortly). */
  count: number;
  saving: boolean;
  error?: string | null;
  /** Retry failed edits without asking the user to re-enter them. */
  onSave?: () => void;
  onDiscard?: () => void;
}

/**
 * Auto-save feedback with an explicit failed state and manual retry.
 * Hidden while clean; errors remain visible until retried or discarded.
 */
export default function SaveBar({ count, saving, error, onSave }: SaveBarProps) {
  if (count === 0 && !saving) return null;

  return (
    <div
      className="animate-slide-up fixed right-4 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-lg border border-[var(--color-warm-border)] bg-surface-raised/95 px-4 py-2 shadow-[var(--shadow-overlay)] backdrop-blur supports-[backdrop-filter]:bg-surface-raised/85 group-data-[assistant=docked]/shell:right-[calc(var(--assistant-panel-width)+1rem)] csp-static-da00adfdee1b"

      role={error && !saving ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span
        className={`size-2 shrink-0 rounded-full ${error && !saving ? 'bg-[var(--color-danger)]' : 'bg-[var(--color-primary)]'} ${saving ? 'animate-pulse' : ''}`}
        aria-hidden="true"
      />
      <span className={`text-xs font-semibold ${error && !saving ? 'text-[var(--status-danger-fg)]' : 'text-[var(--color-primary-accessible)]'}`}>
        {saving ? 'Saving…' : error || 'Auto-saving…'}
      </span>
      {error && !saving && onSave && (
        <button type="button" onClick={onSave} className="interactive min-h-11 shrink-0 rounded-lg border border-[var(--color-warm-border)] px-3 text-xs font-semibold text-ink">
          Retry
        </button>
      )}
    </div>
  );
}
