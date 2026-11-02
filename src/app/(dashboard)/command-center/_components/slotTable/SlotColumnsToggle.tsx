'use client';

import type { UseTableViewsResult } from '@/hooks/useTableViews';

/**
 * Shortcut kept from the old per-panel button, now page-level: "All columns"
 * shows every hideable column, "Essential columns" returns to the default
 * set. Edits the working layout like any column change (unsaved until saved).
 */
export default function SlotColumnsToggle({ views }: { views: UseTableViewsResult }) {
  const hideable = views.managerColumns.filter((c) => c.hideable);
  const allShown = hideable.length > 0 && hideable.every((c) => c.visible);
  return (
    <button
      type="button"
      aria-pressed={allShown}
      onClick={() => views.setVisibility(allShown ? (c) => c.defaultVisible ?? true : () => true)}
      className="interactive hidden min-h-11 shrink-0 items-center rounded-sm border border-warm-border bg-surface-raised px-3 text-xs font-semibold text-ink hover:bg-muted-bg md:inline-flex"
    >
      {allShown ? 'Essential columns' : 'All columns'}
    </button>
  );
}
