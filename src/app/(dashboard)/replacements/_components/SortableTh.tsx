'use client';

import type { SortKey, SortState } from './poolSort';

export function SortableTh({
  label, sortKey, sort, onSort, className = '',
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  return (
    <th
      className={`px-3 py-2.5 label-th ${className}`}
      aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`group inline-flex items-center gap-1 uppercase transition-colors hover:text-charcoal ${active ? 'text-charcoal' : ''}`}
        title={`Sort by ${label}`}
      >
        <span className="text-left">{label}</span>
        <span
          aria-hidden
          className={`text-[9px] leading-none transition-opacity ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}
        >
          {active && sort!.dir === -1 ? '▼' : '▲'}
        </span>
      </button>
    </th>
  );
}
