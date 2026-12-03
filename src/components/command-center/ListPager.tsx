'use client';

/**
 * Fixed-height pager for the backlog lanes — same anatomy as the Job Journey
 * timeline's pager (range counter + prev/next + page indicator), so a long
 * lane stays a page instead of turning the rail into a scroll well.
 *
 * Labels are Prev/Next rather than the journey's Newer/Older: these lanes are
 * re-sortable (oldest, newest, company A→Z), so a time word would be wrong
 * for two of the three orders.
 */
export interface ListPagerProps {
  /** 0-based index of the page being shown. */
  page: number;
  pageCount: number;
  /** 1-based index of the first visible row. */
  rangeStart: number;
  /** 1-based index of the last visible row. */
  rangeEnd: number;
  /** Rows in the filtered list, not on the page. */
  total: number;
  onPage: (page: number) => void;
  /** Describes the lane for screen readers, e.g. "wait list". */
  label: string;
}

export default function ListPager({
  page,
  pageCount,
  rangeStart,
  rangeEnd,
  total,
  onPage,
  label,
}: ListPagerProps) {
  if (pageCount <= 1) return null;

  return (
    <div className="flex items-center justify-between gap-3 border-t border-neutral-100 px-4 py-2">
      <p className="text-xs text-neutral-500 tabular-nums">
        {rangeStart}–{rangeEnd} of {total}
      </p>
      <div className="flex items-center gap-1">
        <PagerButton
          label="Prev"
          ariaLabel={`Previous page of ${label}`}
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
        />
        <span className="px-1 text-xs font-semibold tabular-nums text-neutral-500">
          {page + 1}/{pageCount}
        </span>
        <PagerButton
          label="Next"
          ariaLabel={`Next page of ${label}`}
          disabled={page >= pageCount - 1}
          onClick={() => onPage(page + 1)}
        />
      </div>
    </div>
  );
}

function PagerButton({
  label,
  ariaLabel,
  disabled,
  onClick,
}: {
  label: string;
  ariaLabel: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      // flat-allow: button
      className="interactive rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-neutral-200 disabled:hover:text-neutral-600"
    >
      {label}
    </button>
  );
}
