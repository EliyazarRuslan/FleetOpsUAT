'use client';

import { ariaSortOf, type SortColumn, type SortState } from '../_lib/sortJobs';

interface SortHeaderProps {
  column: SortColumn;
  label: string;
  sort: SortState | null;
  onSort: (column: SortColumn) => void;
}

/**
 * The header's sort control: cycles asc → desc → the board's own order. A
 * real button so the sort is keyboard-reachable; the chevron only appears on
 * the active column (plus a faint one on hover for discoverability). Shared
 * by SortableTh and the resizable header of a saved table view.
 */
export function SortHeaderButton({ column, label, sort, onSort }: SortHeaderProps) {
  const active = sort?.column === column;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      title={
        !active ? `Sort by ${label}`
        : sort?.dir === 'asc' ? `Sort by ${label} descending`
        : `Clear ${label} sort`
      }
      className="interactive group flex w-full items-center gap-1 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/50"
    >
      <span className={active ? 'text-ink' : ''}>{label}</span>
      <svg
        className={`size-3 shrink-0 transition-all ${
          active
            ? `text-[var(--color-primary-dark)] ${sort?.dir === 'desc' ? 'rotate-180' : ''}`
            : 'text-neutral-300 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100'
        }`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.5}
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
      </svg>
    </button>
  );
}

interface SortableThProps extends SortHeaderProps {
  /** Extra classes for the <th> — width and responsive visibility. */
  className?: string;
}

/** Slot-table header cell around SortHeaderButton. */
export default function SortableTh({ column, label, sort, onSort, className = '' }: SortableThProps) {
  return (
    <th className={`label-th whitespace-nowrap p-0 text-left ${className}`} aria-sort={ariaSortOf(sort, column)}>
      <SortHeaderButton column={column} label={label} sort={sort} onSort={onSort} />
    </th>
  );
}
