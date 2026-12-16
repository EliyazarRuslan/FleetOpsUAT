'use client';

import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import SearchNoMatches from '@/components/ui/SearchNoMatches';
import StatusBadge from '@/components/ui/StatusBadge';
import { PLATE_COL, PlateCell, TD, TH, TruncCell, usePagedRows, visibleColumns } from '@/components/ui/table';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import { fmtInt } from '@/lib/format/number';
import type { UtilizationVehicle } from '@/server/utilization';
import { Panel } from './UtilizationSections';
import {
  filterVehicles, foStatus, PAGE_SIZE, sortVehicles, vehicleSortValue, type VehicleSort, type VehicleSortField,
} from './utilization.helpers';

/* ── Adjustment drill-down — the audit trail for the uplift ───────────────── */
interface Column {
  key: string;
  label: string;
  className?: string;
  sortField: VehicleSortField;
  value?: (v: UtilizationVehicle) => unknown;
  hideWhenUniform?: boolean;
  hideWhenEmpty?: boolean;
  render: (v: UtilizationVehicle) => React.ReactNode;
}

const badge = (status: string | undefined) => (status ? <StatusBadge status={status} size="sm" /> : '—');
const uniform = (field: VehicleSortField) => ({ value: (v: UtilizationVehicle) => vehicleSortValue(v, field), hideWhenUniform: true });

// Every column but the plate hides when all rows share one value (e.g. every
// vehicle is a replacement, or the product tab already narrows to one product).
const ADJUSTMENT_COLUMNS: Column[] = [
  { key: 'plate', label: 'Vehicle', className: PLATE_COL, sortField: 'plate', render: (v) => <PlateCell plate={v.plate} /> },
  { key: 'category', label: 'Category', sortField: 'category', ...uniform('category'), render: (v) => badge(foStatus(v.foCategory)) },
  { key: 'subgroup', label: 'Subgroup', className: 'min-w-[9rem]', sortField: 'subgroup', ...uniform('subgroup'), render: (v) => v.subgroup },
  { key: 'product', label: 'Product', className: 'whitespace-nowrap text-neutral-500', sortField: 'product', ...uniform('product'), render: (v) => v.product },
  { key: 'mxStatus', label: 'MX status', sortField: 'mxStatus', ...uniform('mxStatus'), render: (v) => badge(v.mxStatus || undefined) },
  {
    key: 'covers', label: 'Covering', className: 'tabular-nums', sortField: 'covers',
    ...uniform('covers'), hideWhenEmpty: true, render: (v) => <TruncCell text={v.covers} />,
  },
];

function SortHeader({ col, sort, onSort }: { col: Column; sort: VehicleSort | null; onSort: (f: VehicleSortField) => void }) {
  const active = sort?.field === col.sortField;
  const ariaSort = active ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined;
  return (
    <th scope="col" aria-sort={ariaSort} className={`${TH} sticky top-0 z-10 bg-surface-raised ${col.className ?? ''}`}>
      <button
        type="button"
        onClick={() => onSort(col.sortField)}
        className={`group inline-flex items-center gap-1 rounded-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${active ? 'text-ink' : ''}`}
      >
        {col.label}
        {/* polish-allow:disabled-fade Only the sort arrow appears on hover. */}
        <span aria-hidden className={`text-xs leading-none ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}>
          {active && sort.dir === -1 ? '▼' : '▲'}
        </span>
      </button>
    </th>
  );
}

function useAdjustmentRows(adjustments: UtilizationVehicle[]) {
  const search = useSearchQuery({ plate: false });
  const [sort, setSort] = useState<VehicleSort | null>(null);
  const rows = sortVehicles(filterVehicles(adjustments, search.query), sort);
  const paged = usePagedRows(rows, `${search.query}|${sort?.field}|${sort?.dir}|${adjustments.length}`, PAGE_SIZE);
  const onSort = (field: VehicleSortField) =>
    setSort((cur) => (cur?.field === field ? { field, dir: cur.dir === 1 ? -1 : 1 } : { field, dir: 1 }));
  return { search, sort, onSort, rows, paged };
}

function AdjustmentsTable({ adjustments }: { adjustments: UtilizationVehicle[] }) {
  const { search, sort, onSort, rows, paged } = useAdjustmentRows(adjustments);
  // Decide columns on the whole list so they don't jump while searching.
  const columns = visibleColumns(ADJUSTMENT_COLUMNS, adjustments);
  return (
    <div>
      <div data-toolbar className="flat-band">
        <SearchInput
          value={search.input}
          onChange={(e) => search.onChange(e.target.value)}
          onClear={search.clear}
          placeholder="Search plate, subgroup or covered vehicle"
          aria-label="Search FleetOps adjustments"
          className="max-w-sm"
        />
      </div>
      {rows.length === 0 ? (
        <div className="flat-gutter py-3"><SearchNoMatches noun="vehicles" query={search.input} onClear={search.clear} /></div>
      ) : (
        <div className="max-h-[70dvh] overflow-auto">
          <table className="flat-tinted-table w-full text-sm">
            <thead className="border-b border-[var(--color-warm-border)]">
              <tr>
                {columns.map((c) => <SortHeader key={c.key} col={c} sort={sort} onSort={onSort} />)}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {paged.rows.map((v) => (
                <tr key={v.plate} className="hover:bg-neutral-50/60">
                  {columns.map((c) => <td key={c.key} className={`${TD} ${c.className ?? ''}`}>{c.render(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flat-gutter">
        <Pagination page={paged.page} pageCount={paged.pageCount} onPage={paged.setPage} total={paged.total} pageSize={paged.pageSize} noun="vehicle" />
      </div>
    </div>
  );
}

export function AdjustmentsPanel({ adjustments }: { adjustments: UtilizationVehicle[] }) {
  return (
    <Panel
      title={`FleetOps adjustments (${fmtInt(adjustments.length)})`}
      sub="Vehicles MX reports as not hired but FleetOps has out with a customer: the exact uplift, plate by plate."
      bleed
    >
      {adjustments.length === 0 ? (
        <div className="flat-gutter"><EmptyState compact bare title="No replacement or short-term vehicles out right now" /></div>
      ) : (
        <AdjustmentsTable adjustments={adjustments} />
      )}
    </Panel>
  );
}

/* ── Committed — reserved vehicles, deliberately outside the utilization % ── */
export function CommittedPanel({ committed }: { committed: UtilizationVehicle[] }) {
  if ((committed?.length ?? 0) === 0) return null;
  return (
    <Panel
      title={`Reserved vehicles (${fmtInt(committed.length)})`}
      sub="Reserved for replacement or short term: held for a booking, not out. Never counted in the utilization percentage."
    >
      <ul className="flex flex-wrap gap-1.5">
        {committed.map((v) => (
          <li key={v.plate} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-neutral-100 px-2 py-1 text-sm">
            <PlateCell plate={v.plate} />
            <span className="text-neutral-500">{v.subgroup}</span>
            {v.covers && <span className="tabular-nums text-neutral-500">→ {v.covers}</span>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
