'use client';

import { cn } from '@/lib/utils';

/**
 * Table-footer pager for list pages (fleet tabs, replacement pool,
 * availability registers, settings users). Hides itself on a single page.
 * GB CRM anatomy: ‹ chevron · numbered pages (gold-outlined current) · ›.
 * Distinct from the command-center's ListPager, which is a fixed-height lane
 * pager with its own compact anatomy.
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

const cellBase =
  'dashboard-control interactive inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal';

/** Page numbers to render: sliding window around the current page with edge
 *  pages pinned; `null` marks an ellipsis gap. */
function pageWindow(page: number, pageCount: number): (number | null)[] {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const inner = [page - 1, page, page + 1].filter((p) => p > 1 && p < pageCount);
  const items: (number | null)[] = [1];
  if (inner[0] !== undefined && inner[0] > 2) items.push(null);
  items.push(...inner);
  if (inner[inner.length - 1] !== undefined && inner[inner.length - 1] < pageCount - 1) items.push(null);
  items.push(pageCount);
  return items;
}

export default function TablePager({ page, pageCount, onPage, total, pageSize, label }: TablePagerProps) {
  if (pageCount <= 1) return null;

  const showRange = total != null && pageSize != null;
  const rangeStart = showRange ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = showRange ? Math.min(page * pageSize, total) : 0;

  return (
    <div className="dashboard-pager flex items-center justify-between border-t border-neutral-100 px-4 py-2">
      <p className="text-xs text-neutral-500">
        {showRange && `${rangeStart}–${rangeEnd} of ${total.toLocaleString()}${label ? ` ${label}` : ''}`}
      </p>
      <nav className="flex items-center gap-1" aria-label="Pagination">
        <button
          type="button"
          onClick={() => onPage(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label="Previous page"
          className={cn(cellBase, 'text-neutral-500 hover:bg-neutral-50 disabled:opacity-40')}
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        {pageWindow(page, pageCount).map((p, i) =>
          p === null ? (
            <span key={`gap-${i}`} className="px-1 text-xs text-neutral-400">…</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPage(p)}
              aria-label={`Page ${p}`}
              aria-current={p === page ? 'page' : undefined}
              className={cn(
                cellBase,
                p === page
                  ? 'border border-[var(--color-primary)] bg-[var(--color-primary-50)] font-semibold text-charcoal'
                  : 'text-neutral-600 hover:bg-neutral-50',
              )}
            >
              {p}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => onPage(Math.min(pageCount, page + 1))}
          disabled={page >= pageCount}
          aria-label="Next page"
          className={cn(cellBase, 'text-neutral-500 hover:bg-neutral-50 disabled:opacity-40')}
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </nav>
    </div>
  );
}
