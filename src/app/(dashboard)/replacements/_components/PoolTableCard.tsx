'use client';

import PoolMobileCards from './PoolMobileCards';
import type { SortKey, SortState } from './poolSort';
import PoolTableLg, { type PoolGroupControls } from './PoolTableLg';
import PoolTableMd from './PoolTableMd';
import type { PoolGroup, PoolRowContext, ReplacementVehicle } from './poolTypes';

interface PoolTableCardProps {
  groups: PoolGroup[];
  pageVehicles: ReplacementVehicle[];
  groupControls: PoolGroupControls;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  row: PoolRowContext;
}

/** Table view body (inside the tab frame's card): lg grouped table · md compact table · mobile cards. */
export default function PoolTableCard({ groups, pageVehicles, groupControls, sort, onSort, row }: PoolTableCardProps) {
  return (
    <>
      <PoolTableLg groups={groups} groupControls={groupControls} sort={sort} onSort={onSort} row={row} />
      <PoolTableMd pageVehicles={pageVehicles} sort={sort} onSort={onSort} row={row} />
      <PoolMobileCards pageVehicles={pageVehicles} row={row} />
    </>
  );
}
