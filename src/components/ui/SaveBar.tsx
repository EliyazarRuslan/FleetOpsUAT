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
 * Sticky page-level save affordance for staged-edit surfaces. Pinned to the TOP
 * of the surface so the Save control sits by the page header. Always present so
 * the page reads as "edit then Save". Save is disabled while clean; Discard and
 * the unsaved-count only appear once there are pending edits.
 */
export default function SaveBar({ count, saving, onSave, onDiscard }: SaveBarProps) {
  const dirty = count > 0;

  return (
    <div className="sticky top-0 z-30 flex items-center justify-end gap-3 border-b border-neutral-200 bg-white/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-white/80">
      {dirty && (
        <span className="mr-auto inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
          {count} unsaved change{count === 1 ? '' : 's'}
        </span>
      )}
      {dirty && (
        <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
      )}
      <Button size="sm" onClick={onSave} disabled={!dirty} loading={saving}>
        Save{dirty ? ` (${count})` : ''}
      </Button>
    </div>
  );
}
