'use client';

import type { RefObject } from 'react';
import { preferredScrollBehavior } from '@/lib/a11y';
import { fmtInt } from '@/lib/format/number';
import { DISABLED_CONTROL, FOCUS_RING } from './controlStates';
import { cn } from '@/lib/utils';
import { pageRange, pageWindow } from './pageWindow';

/**
 * The one numbered pager for dashboard tables: "51–100 of 1,234 vehicles"
 * on the left, ‹ 1 … 4 5 6 … 25 › on the right (gold-outlined current page).
 * Pair it with `usePageParam()` so the page lives in `?page=`, and with
 * `DEFAULT_PAGE_SIZE` so every table pages the same way. Hides itself when
 * everything fits on one page.
 *
 * (The command-center lanes keep their compact ListPager.)
 */
export interface PaginationProps {
  /** 1-based current page. */
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  /** Rows in the full (filtered) list — enables the range readout. */
  total?: number;
  /** Rows per page; needed alongside `total` for the range readout. */
  pageSize?: number;
  /** Singular noun for the readout, pluralised by count: "vehicle". */
  noun?: string;
  /** Legacy: noun already in the plural, appended as-is ("vehicles"). */
  label?: string;
  /** The server stopped counting at total. */
  countCapped?: boolean;
  /** Scroll the list heading into view when changing pages. */
  scrollTargetRef?: RefObject<HTMLElement | null>;
}

const cellBase = cn(
  'dashboard-control interactive inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-medium transition-colors',
  FOCUS_RING,
);

function Chevron({ d }: { d: string }) {
  return (
    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

function readout({ page, total, pageSize, noun, label, countCapped }: PaginationProps): string {
  if (total == null || pageSize == null) return '';
  if (countCapped) return `${pageRange(page, pageSize, total)} loaded · ${fmtInt(total)}+ total`;
  const text = pageRange(page, pageSize, total, noun);
  return label ? `${text} ${label}` : text;
}

function PageButtons({ page, pageCount, onPage }: Pick<PaginationProps, 'page' | 'pageCount' | 'onPage'>) {
  let gap = 0;
  return pageWindow(page, pageCount).map((p) => {
    if (p === null) {
      gap += 1;
      return <span key={`gap-${gap}`} className="px-1 text-xs text-decor" aria-hidden>…</span>;
    }
    const current = p === page;
    return (
      <button
        key={p}
        type="button"
        onClick={() => onPage(p)}
        aria-label={`Page ${p}`}
        aria-current={current ? 'page' : undefined}
        className={cn(
          cellBase,
          current
            ? 'border border-[var(--color-primary)] bg-[var(--color-primary-50)] font-semibold text-ink'
            : 'text-neutral-600 hover:bg-neutral-50',
        )}
      >
        {p}
      </button>
    );
  });
}

export default function Pagination(props: PaginationProps) {
  const { pageCount, scrollTargetRef } = props;
  if (pageCount <= 1) return null;
  const page = Math.min(Math.max(1, props.page), pageCount);

  function onPage(next: number) {
    props.onPage(next);
    if (next !== page) {
      scrollTargetRef?.current?.scrollIntoView({ block: 'start', behavior: preferredScrollBehavior() });
    }
  }

  return (
    <div className="dashboard-pager flex items-center justify-between gap-3 border-t border-neutral-100 px-4 py-2">
      <p className="text-xs text-neutral-500 tabular-nums">{readout({ ...props, page })}</p>
      <nav className="flex items-center gap-1" aria-label="Pagination">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
          className={cn(cellBase, 'text-neutral-500 hover:bg-neutral-50', DISABLED_CONTROL)}
        >
          <Chevron d="M15 19l-7-7 7-7" />
        </button>
        <PageButtons page={page} pageCount={pageCount} onPage={onPage} />
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= pageCount}
          aria-label="Next page"
          className={cn(cellBase, 'text-neutral-500 hover:bg-neutral-50', DISABLED_CONTROL)}
        >
          <Chevron d="M9 5l7 7-7 7" />
        </button>
      </nav>
    </div>
  );
}
