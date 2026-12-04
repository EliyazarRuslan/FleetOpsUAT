'use client';

/**
 * "Collapse all / Expand all" toggle for grouped tables. Label follows the
 * dominant next action: shows Collapse all until every group is collapsed.
 */
export default function CollapseAllButton({
  allCollapsed,
  onCollapseAll,
  onExpandAll,
}: {
  allCollapsed: boolean;
  onCollapseAll: () => void;
  onExpandAll: () => void;
}) {
  return (
    <button
      type="button"
      onClick={allCollapsed ? onExpandAll : onCollapseAll}
      title="Collapse or expand every group — remembered for your login"
      // flat-allow: button — toolbar action
      className="interactive inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        {allCollapsed ? (
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l4-4 4 4M8 15l4 4 4-4" />
        ) : (
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 5l4 4 4-4M8 19l4-4 4 4" />
        )}
      </svg>
      {allCollapsed ? 'Expand all' : 'Collapse all'}
    </button>
  );
}
