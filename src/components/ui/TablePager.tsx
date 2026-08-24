'use client';

/**
 * Table-footer pager for list pages (fleet tabs, replacement pool,
 * availability registers). Hides itself on a single page. Distinct from the
 * command-center's ListPager, which is a fixed-height lane pager with its own
 * compact anatomy.
 */
interface TablePagerProps {
  /** 1-based current page. */
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  /** Rows in the full (filtered) list — enables the "start–end of total" readout. */
  total?: number;
  /** Rows per page; needed alongside `total` for the range readout. */
  pageSize?: number;
  /** Optional noun appended to the count, e.g. "vehicles". */
  label?: string;
}

const pagerBtn =
  'interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal';

export default function TablePager({ page, pageCount, onPage, total, pageSize, label }: TablePagerProps) {
  if (pageCount <= 1) return null;

  const showRange = total != null && pageSize != null;
  const rangeStart = showRange ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = showRange ? Math.min(page * pageSize, total) : 0;

  return (
    <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
      <p className="text-xs text-neutral-500">
        {showRange && `${rangeStart}–${rangeEnd} of ${total.toLocaleString()}${label ? ` ${label}` : ''}`}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPage(Math.max(1, page - 1))}
          disabled={page <= 1}
          className={pagerBtn}
        >
          Prev
        </button>
        <span className="text-xs text-neutral-500">{page}/{pageCount}</span>
        <button
          type="button"
          onClick={() => onPage(Math.min(pageCount, page + 1))}
          disabled={page >= pageCount}
          className={pagerBtn}
        >
          Next
        </button>
      </div>
    </div>
  );
}
