'use client';

import Button from '@/components/ui/Button';

interface SaveBarProps {
  /** Number of pending field edits. 0 → clean state (Save disabled, no Discard). */
  count: number;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}

/**
 * Floating save affordance for staged-edit surfaces. Hidden while clean so it
 * does not interrupt dense pages; appears near the viewport edge once edits are
 * pending and stays visible while the save request is in flight.
 */
export default function SaveBar({ count, saving, onSave, onDiscard }: SaveBarProps) {
  const dirty = count > 0;

  if (!dirty && !saving) return null;

  return (
    <div
      className="animate-slide-up fixed left-4 right-4 z-40 flex items-center justify-between gap-3 rounded-2xl border border-[var(--color-primary)]/30 bg-white/95 px-3 py-3 shadow-[0_18px_45px_rgba(28,28,30,0.16)] backdrop-blur supports-[backdrop-filter]:bg-white/85 sm:left-auto sm:right-20 sm:min-w-[24rem] sm:px-4"
      style={{
        bottom: 'calc(var(--floating-bubble-gap) + env(safe-area-inset-bottom, 0px))',
      }}
      role="status"
    >
      <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-[var(--color-primary-accessible)]">
        <span className="size-2 shrink-0 rounded-full bg-[var(--color-primary)] shadow-[0_0_0_4px_rgba(245,166,35,0.16)]" aria-hidden="true" />
        <span className="truncate">
          {saving
            ? 'Saving changes...'
            : `${count} unsaved change${count === 1 ? '' : 's'}`}
        </span>
      </span>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button size="sm" onClick={onSave} disabled={!dirty} loading={saving}>
          Save{dirty ? ` (${count})` : ''}
        </Button>
      </div>
    </div>
  );
}
