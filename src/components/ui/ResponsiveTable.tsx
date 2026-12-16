'use client';

import { FOCUS_RING, FOCUS_RING_INSET } from './controlStates';
import React, { Fragment, useCallback, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { preferredScrollBehavior } from '@/lib/a11y';
import Button from './Button';
import ErrorState from './ErrorState';
import { pageRange } from './pageWindow';
import { DEFAULT_PAGE_SIZE, paginate } from './table/columns';
import EmptyState from './EmptyState';
import SkeletonRow from './SkeletonRow';
import SkeletonCard from './SkeletonCard';
import { rowClickProps } from './table/rowToggle';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  key: string;
  direction: SortDirection;
}

export interface ResponsiveColumn<T> {
  /** Stable key — used for React keys, sort identity, and a11y scope. */
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** Tailwind width hint for desktop columns, e.g. `"w-24"`. */
  widthClass?: string;
  /** Tailwind alignment hint applied to both `<th>` and `<td>`, e.g. `"text-right"`. */
  alignClass?: string;
  /** Drop this column at the md breakpoint (visible at lg+ only). */
  hideOnMd?: boolean;
  /** Drop this column below xl too (visible at xl+ only) — for tables that
   *  must fit a 1024px viewport; keep the value reachable elsewhere (stacked
   *  in another cell, the row's detail view). */
  hideBelowXl?: boolean;
  /** Opt-in sortable column — emits `onSortChange` callback, does not re-sort data itself. */
  sortable?: boolean;
}

export interface ResponsiveTableExpandable<T> {
  content: (row: T) => React.ReactNode;
  /** Row key to pre-expand on first mount (uncontrolled). */
  defaultExpandedKey?: string;
}

export interface ResponsiveTableProps<T> {
  data: T[];
  columns: ResponsiveColumn<T>[];
  rowKey: (row: T) => string;
  /** Mobile (<md) renderer — called for each paged row under a <div className="md:hidden"> stack. */
  mobileCard: (row: T) => React.ReactNode;
  /** Cards per phone page. Defaults to 5 for nested lists and 50 otherwise. */
  cardPageSize?: number;
  /** Stable identity of the applied filters, tab and external page, independent of refreshed rows. */
  resetKey?: string | number;
  onRowClick?: (row: T) => void;
  expandable?: ResponsiveTableExpandable<T>;
  /** Rendered when `data` is empty and not loading/erroring. Falls back to EmptyState. */
  empty?: React.ReactNode;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  className?: string;
  /** Alternate row background on desktop. */
  zebra?: boolean;
  /** Controlled sort state (v2 — host owns the data ordering). */
  sort?: SortState | null;
  onSortChange?: (next: SortState | null) => void;
  /** Override the default "No records found" empty-state title. */
  emptyTitle?: string;
  emptyDescription?: React.ReactNode;
  /**
   * Visual variant — controls header band styling.
   *
   * - `'list'` (default): full-width list-page treatment. Applies the
   *   `.crm-list-table` wrapper so the thead uses the GBCR gold header
   *   band tokens (`--gbcr-table-header-*`).
   * - `'nested'`: sub-grid treatment for detail pages / drawers. Applies
   *   the `.subgrid-panel` wrapper so the thead uses the neutral slate
   *   tokens (`--gbcr-subgrid-thead-*`). Never gold.
   *
   * See DESIGN.md §7.
   */
  variant?: 'list' | 'nested';
  /**
   * Pin the first column to the left edge while the body scrolls horizontally.
   * Useful when the leading column is the row identity (vehicle plate,
   * customer name) and the rest of the row is wide enough to scroll.
   */
  stickyFirstCol?: boolean;
  /**
   * Pin the last column to the right edge. Intended for tables whose final
   * column is an actions menu that must stay reachable at mid widths.
   * When left undefined, the component auto-enables sticky-last behavior in
   * the 900-1280px range via the `.rt-sticky-last-auto` CSS utility.
   */
  stickyActionCol?: boolean;
}

/* ------------------------------------------------------------------ *
 * Icons
 * ------------------------------------------------------------------ */

/** The keyboard control for an expandable row: a real button carrying aria-expanded. */
function ExpandToggle({ expanded, onToggle, className }: { expanded: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-label={expanded ? 'Hide row details' : 'Show row details'}
      className={cn('interactive touch-hit -m-1 rounded-md p-1', FOCUS_RING_INSET, className)}
    >
      <ChevronRightIcon className={cn(expanded && 'rotate-90')} />
    </button>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      className={cn('size-3.5 shrink-0 text-neutral-500 transition-transform', className)}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

function SortIcon({ state }: { state: 'asc' | 'desc' | 'none' }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 12 12"
      className="ml-1 size-3"
    >
      <path
        d="M6 2.5L9 6H3L6 2.5Z"
        className={state === 'asc' ? 'fill-neutral-700' : 'fill-neutral-300'}
      />
      <path
        d="M6 9.5L3 6H9L6 9.5Z"
        className={state === 'desc' ? 'fill-neutral-700' : 'fill-neutral-300'}
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

// overflow-x: auto also makes overflow-y compute to auto, trapping sticky
// headers even on tables that fit. Only opt into a scrollport when necessary.
function observeTableWidth(shell: HTMLDivElement | null) {
  const table = shell?.querySelector('table');
  if (!shell || !table) return;
  if (typeof ResizeObserver === 'undefined') {
    shell.toggleAttribute('data-scroll-x', true);
    return;
  }
  const observer = new ResizeObserver(() => {
    shell.toggleAttribute('data-scroll-x', table.offsetWidth > shell.clientWidth);
  });
  observer.observe(shell);
  observer.observe(table);
  return () => observer.disconnect();
}

function useCardPage<T>(data: T[], size: number, sort: SortState | null, resetKey?: string | number) {
  const [current, setCurrent] = useState({ page: 1, sort, resetKey });
  const reset = !Object.is(current.resetKey, resetKey)
    || current.sort?.key !== sort?.key
    || current.sort?.direction !== sort?.direction;
  const slice = paginate(data, reset ? 1 : current.page, size);
  const goTo = (page: number) => setCurrent({ page, sort, resetKey });
  // Remember a clamped page so adding rows cannot revive a page that disappeared.
  if (reset || current.page !== slice.page) goTo(slice.page);
  return { ...slice, goTo };
}

/** Responsive-visibility class for a column at the md vs lg breakpoint. */
function colVisibilityClass(col: ResponsiveColumn<unknown>): string {
  // Hidden on sm (the table itself is hidden there), visible md and up by default,
  // but dropped at md when `hideOnMd` is set, and below xl when `hideBelowXl` is.
  if (col.hideBelowXl) return 'hidden xl:table-cell';
  return col.hideOnMd ? 'hidden lg:table-cell' : 'table-cell';
}

/** Count of columns visible at md (used for `colSpan` on expanded rows at md). */
function countVisibleAtMd<T>(columns: ResponsiveColumn<T>[]): number {
  return columns.reduce((n, c) => n + (c.hideOnMd || c.hideBelowXl ? 0 : 1), 0);
}

/* ------------------------------------------------------------------ *
 * Component
 * ------------------------------------------------------------------ */

// react-doctor-disable-next-line react-doctor/no-giant-component -- generic table primitive handling desktop+mobile+expand+actions; splitting would break the single-prop API consumers rely on
export default function ResponsiveTable<T>({
  data,
  columns,
  rowKey,
  mobileCard,
  onRowClick,
  expandable,
  empty,
  loading = false,
  error = null,
  onRetry,
  className,
  zebra = false,
  sort = null,
  onSortChange,
  emptyTitle = 'No records found',
  emptyDescription,
  variant = 'list',
  cardPageSize,
  resetKey,
  stickyFirstCol = false,
  stickyActionCol,
}: ResponsiveTableProps<T>) {
  // Auto-enable sticky last column at mid widths when caller didn't express
  // a preference. The CSS utility is media-query-gated so desktop tables are
  // unaffected. If the caller explicitly opts out (`false`), we skip the
  // auto-utility too.
  const stickyLastExplicit = stickyActionCol === true;
  const stickyLastAuto = stickyActionCol === undefined;
  const scrollShellClass = cn(
    'rt-scroll',
    stickyFirstCol && 'rt-sticky-first',
    stickyLastExplicit && 'rt-sticky-last',
    stickyLastAuto && 'rt-sticky-last-auto',
  );
  // Map variant → utility class that feeds globals.css thead rules.
  // - `crm-list-table` → gold band (list pages)
  // - `subgrid-panel`  → neutral slate (nested sub-grids)
  const variantClass = variant === 'nested' ? 'subgrid-panel' : 'crm-list-table';
  const [expandedKey, setExpandedKey] = useState<string | null>(
    expandable?.defaultExpandedKey ?? null,
  );

  const toggleExpanded = useCallback(
    (key: string) => setExpandedKey((curr) => (curr === key ? null : key)),
    [],
  );

  const cardTop = useRef<HTMLDivElement>(null);
  const defaultSize = variant === 'nested' ? 5 : DEFAULT_PAGE_SIZE;
  const size = cardPageSize && Number.isInteger(cardPageSize) && cardPageSize > 0 ? cardPageSize : defaultSize;
  const cards = useCardPage(data, size, sort, resetKey);
  function changeCardPage(next: number) {
    cards.goTo(next);
    cardTop.current?.scrollIntoView?.({ block: 'start', behavior: preferredScrollBehavior() });
  }

  const totalCols = columns.length + (expandable ? 1 : 0);
  const mdVisibleCols = countVisibleAtMd(columns) + (expandable ? 1 : 0);

  const handleSort = useCallback(
    (col: ResponsiveColumn<T>) => {
      if (!col.sortable || !onSortChange) return;
      if (!sort || sort.key !== col.key) {
        onSortChange({ key: col.key, direction: 'asc' });
        return;
      }
      if (sort.direction === 'asc') {
        onSortChange({ key: col.key, direction: 'desc' });
        return;
      }
      onSortChange(null);
    },
    [sort, onSortChange],
  );

  /* ------------------------------ *
   * Error branch
   * ------------------------------ */
  if (error) {
    return (
      <div className={cn('w-full', className)}>
        <div role="alert" className="flat-table-error">
          <ErrorState what="records" error={error} onRetry={onRetry} />
        </div>
      </div>
    );
  }

  /* ------------------------------ *
   * Loading branch
   * ------------------------------ */
  if (loading) {
    const skeletonColWidths = columns.map((c) => c.widthClass);
    return (
      <output className={cn('block w-full', className)} aria-busy="true" aria-label="Loading">
        {/* Mobile skeletons */}
        <div className="space-y-3 md:hidden">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>

        {/* Desktop / md+ skeleton table — table itself is decorative so screen
            readers don't announce the placeholder rows as real data. */}
        <div
          className={cn(
            'flat-table-frame hidden overflow-x-clip overflow-y-visible rounded-xl border border-neutral-200 bg-surface-raised md:block',
            variantClass,
          )}
        >
          <div className={scrollShellClass}>
          <table className="w-full text-sm" aria-hidden role="presentation">
            <thead>
              <tr className="border-b border-neutral-100 bg-neutral-50/80">
                {expandable && <th aria-hidden className="w-8 p-3" />}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={cn(
                      'label-th px-4 py-3 text-left',
                      col.widthClass,
                      col.alignClass,
                      colVisibilityClass(col as ResponsiveColumn<unknown>),
                    )}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 5 }).map((_, i) => (
                <SkeletonRow
                  key={i}
                  cols={totalCols}
                  colWidths={expandable ? ['w-4', ...skeletonColWidths] : skeletonColWidths}
                />
              ))}
            </tbody>
          </table>
          </div>
        </div>
      </output>
    );
  }

  /* ------------------------------ *
   * Empty branch
   * ------------------------------ */
  if (data.length === 0) {
    return (
      <div className={cn('w-full', className)}>
        {empty ?? <EmptyState title={emptyTitle} description={emptyDescription} />}
      </div>
    );
  }

  /* ------------------------------ *
   * Data branch
   * ------------------------------ */
  return (
    <div className={cn('w-full', className)}>
      {/* ── Mobile (<md): card stack ── */}
      <div ref={cardTop} className="flat-table-frame divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-surface-raised md:hidden">
        {cards.rows.map((row) => {
          const key = rowKey(row);
          const isExpanded = expandable && expandedKey === key;
          const clickable = Boolean(onRowClick) || Boolean(expandable);

          const handleMobileClick = () => {
            if (expandable) toggleExpanded(key);
            else if (onRowClick) onRowClick(row);
          };

          const interactiveProps = expandable
            ? rowClickProps(handleMobileClick)
            : clickable
            ? {
                role: 'button' as const,
                tabIndex: 0,
                onClick: handleMobileClick,
                onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleMobileClick();
                  }
                },
              }
            : {};

          return (
            <div key={key}>
              <div
                {...interactiveProps}
                className={cn(
                  'px-4 py-3',
                  clickable && 'cursor-pointer transition-colors active:bg-neutral-50',
                  clickable && FOCUS_RING,
                  isExpanded && 'bg-[color-mix(in_srgb,var(--status-warning-bg)_28%,var(--color-surface-raised))]',
                )}
              >
                <div className="flex items-start gap-3">
                  {expandable && (
                    <ExpandToggle expanded={Boolean(isExpanded)} onToggle={handleMobileClick} className="mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">{mobileCard(row)}</div>
                </div>
              </div>
              {isExpanded && expandable && (
                <div className="border-t border-neutral-100 bg-surface-raised p-4">
                  {expandable.content(row)}
                </div>
              )}
            </div>
          );
        })}
        {cards.pageCount > 1 && (
          <nav aria-label="Card pagination" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <p aria-live="polite" className="text-xs text-neutral-500 tabular-nums">
              Showing {pageRange(cards.page, size, data.length)}
            </p>
            <div className="flex gap-2">
              <Button variant="command" size="sm" className="min-h-11 min-w-11" disabled={cards.page === 1} onClick={() => changeCardPage(cards.page - 1)}>
                Previous
              </Button>
              <Button variant="command" size="sm" className="min-h-11 min-w-11" disabled={cards.page === cards.pageCount} onClick={() => changeCardPage(cards.page + 1)}>
                Next
              </Button>
            </div>
          </nav>
        )}
      </div>

      {/* ── md+: single table; per-cell visibility drops `hideOnMd` cols at md ── */}
      <div
        className={cn(
          'flat-table-frame hidden overflow-x-clip overflow-y-visible rounded-xl border border-neutral-200 bg-surface-raised md:block',
          variantClass,
        )}
      >
        <div ref={observeTableWidth} className={cn(scrollShellClass, 'rt-sticky-header')}>
          <table className={cn('w-full text-sm', zebra && 'table-zebra')}>
            <thead className="sticky top-0 z-10 backdrop-blur-sm">
              <tr className="border-b border-neutral-200">
                {expandable && <th scope="col" className="w-8 p-3"><span className="sr-only">Details</span></th>}
                {columns.map((col) => {
                  const sortState: 'asc' | 'desc' | 'none' =
                    sort && sort.key === col.key ? sort.direction : 'none';
                  const clickable = col.sortable && Boolean(onSortChange);
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={
                        col.sortable
                          ? sortState === 'asc'
                            ? 'ascending'
                            : sortState === 'desc'
                              ? 'descending'
                              : 'none'
                          : undefined
                      }
                      onClick={clickable ? () => handleSort(col) : undefined}
                      onKeyDown={
                        clickable
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSort(col);
                              }
                            }
                          : undefined
                      }
                      tabIndex={clickable ? 0 : undefined}
                      className={cn(
                        'label-th px-4 py-3 text-left',
                        col.widthClass,
                        col.alignClass,
                        colVisibilityClass(col as ResponsiveColumn<unknown>),
                        clickable && 'cursor-pointer select-none hover:text-neutral-700',
                        clickable && FOCUS_RING_INSET,
                      )}
                    >
                      <span className="inline-flex items-center">
                        {col.header}
                        {col.sortable && <SortIcon state={sortState} />}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {data.map((row) => {
                const key = rowKey(row);
                const isExpanded = expandable && expandedKey === key;
                const clickable = Boolean(onRowClick) || Boolean(expandable);

                const handleRowClick = () => {
                  if (expandable) toggleExpanded(key);
                  else if (onRowClick) onRowClick(row);
                };

                return (
                  <Fragment key={key}>
                    <tr
                      onClick={expandable ? rowClickProps(handleRowClick).onClick : clickable ? handleRowClick : undefined}
                      onKeyDown={
                        clickable && !expandable
                          ? (e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleRowClick();
                              }
                            }
                          : undefined
                      }
                      tabIndex={clickable && !expandable ? 0 : undefined}
                      className={cn(
                        'transition-colors',
                        clickable && FOCUS_RING_INSET,
                        clickable && (variant === 'list'
                          ? 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--status-warning-bg)_20%,var(--color-surface-raised))]'
                          : 'cursor-pointer hover:bg-neutral-50/60'),
                        isExpanded && 'bg-[color-mix(in_srgb,var(--status-warning-bg)_28%,var(--color-surface-raised))]',
                      )}
                    >
                      {expandable && (
                        <td className="w-8 px-3 py-2.5 align-top">
                          <ExpandToggle expanded={Boolean(isExpanded)} onToggle={handleRowClick} />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className={cn(
                            'px-4 py-2.5 text-neutral-700 align-middle',
                            col.widthClass,
                            col.alignClass,
                            colVisibilityClass(col as ResponsiveColumn<unknown>),
                          )}
                        >
                          {col.cell(row)}
                        </td>
                      ))}
                    </tr>
                    {isExpanded && expandable && (
                      <tr className="bg-surface-raised">
                        {/* colSpan needs to match md vs lg visible count. Use
                            the md count; extra cells at lg collapse harmlessly
                            because the expanded <td> is the only cell. */}
                        <td
                          colSpan={totalCols}
                          className="p-0"
                        >
                          {/* Inner wrapper uses correct lg colSpan via a real
                              nested layout — we render a single full-width
                              block and let the browser span naturally. */}
                          <div
                            data-md-colspan={mdVisibleCols}
                            className="border-t border-b-2 border-neutral-200 bg-surface-raised px-6 py-5"
                          >
                            {expandable.content(row)}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
