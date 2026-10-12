'use client';

import TablePager from '@/components/ui/TablePager';
import CollapseAllButton from '@/components/vehicle-availability/CollapseAllButton';
import PoolDetailDrawer from './PoolDetailDrawer';
import PoolMobileCards from './PoolMobileCards';
import type { SortKey, SortState } from './poolSort';
import PoolTableLg, { type PoolGroupControls } from './PoolTableLg';
import PoolTableMd from './PoolTableMd';
import type { PoolGroup, PoolRowContext, ReplacementVehicle } from './poolTypes';

export interface PoolPager {
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}

interface PoolTableCardProps {
  groups: PoolGroup[];
  pageVehicles: ReplacementVehicle[];
  groupControls: PoolGroupControls;
  onCollapseAll: (names: string[]) => void;
  onExpandAll: () => void;
  onCreateCategory: () => void;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  row: PoolRowContext;
  pager: PoolPager;
}

/** Table view card: category tools header · lg grouped table · md compact table · mobile cards · pager. */
export default function PoolTableCard({ groups, pageVehicles, groupControls, onCollapseAll, onExpandAll, onCreateCategory, sort, onSort, row, pager }: PoolTableCardProps) {
  const { collapsedGroups } = groupControls;
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-end gap-2 border-b border-neutral-100 px-3 py-2">
        <button
          type="button"
          onClick={onCreateCategory}
          title="Add a new Replacement Pool category"
          className="interactive inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-charcoal hover:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Create Category
        </button>
        <CollapseAllButton
          allCollapsed={groups.length > 0 && groups.every(([name]) => collapsedGroups.has(name))}
          onCollapseAll={() => onCollapseAll(groups.map(([name]) => name))}
          onExpandAll={onExpandAll}
        />
      </div>

      <PoolTableLg groups={groups} groupControls={groupControls} sort={sort} onSort={onSort} row={row} />
      <PoolTableMd pageVehicles={pageVehicles} sort={sort} onSort={onSort} row={row} />
      <PoolMobileCards pageVehicles={pageVehicles} row={row} />
      <PoolDetailDrawer vehicles={pageVehicles} row={row} />

      <TablePager
        page={pager.page}
        pageCount={pager.pageCount}
        pageSize={pager.pageSize}
        total={pager.total}
        onPage={pager.onPage}
      />
    </div>
  );
}
