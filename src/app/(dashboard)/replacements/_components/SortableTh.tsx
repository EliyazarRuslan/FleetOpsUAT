'use client';

import SortHeaderButton from '@/components/vehicle-availability/SortHeaderButton';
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
  const descending = active && sort?.dir === -1;
  return (
    <th
      className={`px-3 py-2.5 label-th ${className}`}
      aria-sort={active ? (descending ? 'descending' : 'ascending') : undefined}
    >
      <SortHeaderButton label={label} active={active} descending={descending} onClick={() => onSort(sortKey)} />
    </th>
  );
}
