'use client';

import { Fragment, useMemo, useState } from 'react';
import { VehicleStatusBadge } from './StatusPicker';
import { PlateCell, TruncCell, RowExpandButton, rowClickProps } from '@/components/ui/table';
import TablePager from '@/components/ui/TablePager';
import AvailabilityRowDetail from './AvailabilityRowDetail';
import { contractEndClass, displayDate, displayText } from './helpers';
import { EditCell, EditDate, RemarksArea, StatusSelect } from './InlineEditors';
import type { AvailabilityRow, AvailabilitySave } from './types';

/** Matches FLEET_LISTING_PAGE_SIZE precedent. */
const LONG_TERM_PAGE_SIZE = 200;

type SortKey = 'vehicleNo' | 'company' | 'contractEndDate' | 'dateOut';

interface SortState {
  key: SortKey;
  dir: 1 | -1;
}

function compareRows(a: AvailabilityRow, b: AvailabilityRow, sort: SortState): number {
  const va = (a[sort.key] ?? '').trim();
  const vb = (b[sort.key] ?? '').trim();
  if (!va && !vb) return 0;
  if (!va) return 1; // nulls/empties last regardless of direction
  if (!vb) return -1;
  return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' }) * sort.dir;
}

function SortableTh({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  const ariaSort = active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none';
  return (
    <th aria-sort={ariaSort} className={`p-0 ${className ?? ''}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="label-th interactive dashboard-touch flex w-full items-center gap-1 p-3 text-left"
      >
        {label}
        <span className={active ? 'text-[var(--status-warning-fg)]' : 'text-neutral-500'} aria-hidden>
          {active ? (sort.dir === 1 ? '▲' : '▼') : '⇅'}
        </span>
      </button>
    </th>
  );
}

// Width tiers, so the register fits its card from a 1024px viewport up
// (sidebar = 240px). Hidden columns stay reachable in the expanded row
// (AvailabilityRowDetail); Model stacks under the plate below 1400px.
const MODEL_COL = 'hidden min-[1400px]:table-cell';
const XL_COL = 'hidden xl:table-cell';
const WIDE_COL = 'hidden 2xl:table-cell';
/** Company / Sales truncate inside their editor so the columns can shrink. */
const NAME_CAP = 'max-w-[8rem] truncate align-bottom xl:max-w-[10rem]';

/** Stable default so callers without gating don't churn the prop identity. */
const ALWAYS_EDITABLE = (): boolean => true;

interface LongTermTableProps {
  rows: AvailabilityRow[];
  /** When provided, status/remarks become inline-editable (staged). */
  onSave?: AvailabilitySave;
  /** Field-level edit grant check; when a field returns false its editor is greyed + disabled. */
  canEdit?: (field: string) => boolean;
}

export default function LongTermTable({ rows, onSave, canEdit = ALWAYS_EDITABLE }: LongTermTableProps) {
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const toggleRow = (id: number) => setExpandedId((prev) => (prev === id ? null : id));
  // Category choices for reassignment — categories observed across the register.
  const categoryOptions = useMemo(() => {
    const seen = new Set<string>();
    for (const r of rows) {
      const c = r.category?.trim();
      if (c) seen.add(c);
    }
    return [...seen].sort();
  }, [rows]);
  // Vehicle + Company + DateOut + ContractEnd + Status = 5 always; Model
  // (1400px), Sales (xl), Colour/ORD/Remarks/OBU (2xl) responsive — use the max.
  const colSpan = onSave ? 11 : 10;

  const handleSort = (key: SortKey) => {
    setSort((prev) => {
      if (prev?.key !== key) return { key, dir: 1 };
      if (prev.dir === 1) return { key, dir: -1 };
      return null; // asc → desc → off
    });
    setPage(1);
  };

  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => compareRows(a, b, sort));
  }, [rows, sort]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / LONG_TERM_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => sorted.slice((safePage - 1) * LONG_TERM_PAGE_SIZE, safePage * LONG_TERM_PAGE_SIZE),
    [sorted, safePage],
  );

  return (
    <div>
      {/* Desktop */}
      <div className="crm-list-table rt-scroll rt-sticky-first hidden md:block">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <SortableTh label="Vehicle" sortKey="vehicleNo" sort={sort} onSort={handleSort} />
              <th className={`label-th p-3 text-left ${MODEL_COL}`}>Model</th>
              <th className={`label-th p-3 text-left ${WIDE_COL}`}>Colour</th>
              <SortableTh label="Company" sortKey="company" sort={sort} onSort={handleSort} />
              <th className={`label-th p-3 text-left ${XL_COL}`}>Sales</th>
              <th className={`label-th p-3 text-left ${WIDE_COL}`}>ORD</th>
              <SortableTh label="Date out" sortKey="dateOut" sort={sort} onSort={handleSort} />
              <SortableTh label="Contract end" sortKey="contractEndDate" sort={sort} onSort={handleSort} />
              <th className="label-th p-3 text-left">Status</th>
              {onSave && <th className={`label-th p-3 text-left ${WIDE_COL}`}>Remarks</th>}
              <th className={`label-th p-3 text-left ${WIDE_COL}`}>OBU</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {pageRows.map((r) => (
              <Fragment key={r.id}>
              <tr
                className={`cursor-pointer transition-colors ${expandedId === r.id ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]'}`}
                {...rowClickProps(() => toggleRow(r.id))}
              >
                <td className="px-3 py-2.5">
                  <RowExpandButton expanded={expandedId === r.id} onToggle={() => toggleRow(r.id)} label={r.vehicleNo || 'vehicle'}>
                    <PlateCell plate={r.vehicleNo} className="font-semibold" />
                  </RowExpandButton>
                  {/* Below 1400px the Model column is hidden; the model stacks here. */}
                  {r.makeModel?.trim() && (
                    <span className="block max-w-[9rem] truncate pl-[18px] text-xs text-neutral-500 min-[1400px]:hidden" title={r.makeModel}>
                      {r.makeModel}
                    </span>
                  )}
                </td>
                <td className={`max-w-[200px] px-3 py-2.5 text-neutral-600 ${MODEL_COL}`}>
                  <TruncCell text={displayText(r.makeModel)} className="max-w-[200px]" />
                </td>
                <td className={`px-3 py-2.5 text-neutral-600 ${WIDE_COL}`}><TruncCell text={displayText(r.colour)} /></td>
                <td className="px-3 py-2.5 text-neutral-600" title={r.company ?? undefined}>
                  {onSave
                    ? <EditCell row={r} field="company" value={r.company} onSave={onSave} className={NAME_CAP} disabled={!canEdit('company')} />
                    : <span className={`block ${NAME_CAP}`}>{displayText(r.company)}</span>}
                </td>
                <td className={`px-3 py-2.5 text-xs text-neutral-600 ${XL_COL}`} title={r.sales ?? undefined}>
                  {onSave
                    ? <EditCell row={r} field="sales" value={r.sales} onSave={onSave} className={NAME_CAP} disabled={!canEdit('sales')} />
                    : <span className={`block ${NAME_CAP}`}>{displayText(r.sales)}</span>}
                </td>
                <td className={`px-3 py-2.5 text-neutral-600 ${WIDE_COL}`}>
                  {onSave ? (
                    <EditDate row={r} field="ordDate" value={r.ordDate} display={displayDate(r.ordDate)} onSave={onSave} disabled={!canEdit('ordDate')} />
                  ) : (
                    displayDate(r.ordDate)
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-neutral-600">
                  {onSave ? (
                    <EditDate row={r} field="dateOut" value={r.dateOut} display={displayDate(r.dateOut)} onSave={onSave} disabled={!canEdit('dateOut')} />
                  ) : (
                    displayDate(r.dateOut)
                  )}
                </td>
                <td className={`px-3 py-2.5 ${contractEndClass(r.contractEndDate)}`}>
                  {onSave ? (
                    <EditDate
                      row={r}
                      field="contractEndDate"
                      value={r.contractEndDate}
                      display={displayDate(r.contractEndDate)}
                      onSave={onSave}
                      className={contractEndClass(r.contractEndDate)}
                      disabled={!canEdit('contractEndDate')}
                    />
                  ) : (
                    displayDate(r.contractEndDate)
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {onSave ? (
                    <StatusSelect row={r} value={r.status} onSave={onSave} disabled={!canEdit('status')} />
                  ) : r.status?.trim() ? (
                    <VehicleStatusBadge status={r.status} />
                  ) : (
                    '—'
                  )}
                </td>
                {onSave && (
                  <td className={`max-w-[220px] px-3 py-2.5 ${WIDE_COL}`}>
                    <RemarksArea row={r} value={r.remarks} onSave={onSave} disabled={!canEdit('remarks')} />
                  </td>
                )}
                <td className={`px-3 py-2.5 tabular-nums text-neutral-500 ${WIDE_COL}`}>
                  <TruncCell text={displayText(r.obuUnit)} nowrap />
                </td>
              </tr>
              {expandedId === r.id && (
                <tr>
                  <td colSpan={colSpan} className="p-0" onClick={(e) => e.stopPropagation()}>
                    <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile */}
      <div className="divide-y divide-neutral-100 md:hidden">
        {pageRows.map((r) => (
          <div key={r.id}>
            <button
              type="button"
              onClick={() => toggleRow(r.id)}
              aria-expanded={expandedId === r.id}
              className={`interactive dashboard-touch block w-full px-4 py-3 text-left ${expandedId === r.id ? 'bg-[var(--color-primary-50)]' : ''}`}
            >
              <span className="flex items-center gap-2">
                <PlateCell plate={r.vehicleNo} className="font-semibold" />
                {r.status?.trim() && <VehicleStatusBadge status={r.status} />}
              </span>
              <span className="mt-0.5 block truncate text-xs text-neutral-500">{displayText(r.company)}</span>
              <span className="mt-0.5 block text-xs">
                <span className="text-neutral-500">Contract end: </span>
                <span className={contractEndClass(r.contractEndDate)}>{displayDate(r.contractEndDate)}</span>
              </span>
            </button>
            {expandedId === r.id && <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />}
          </div>
        ))}
      </div>

      {/* Pagination */}
      <TablePager
        page={safePage}
        pageCount={totalPages}
        pageSize={LONG_TERM_PAGE_SIZE}
        total={sorted.length}
        label="vehicles"
        onPage={setPage}
      />
    </div>
  );
}
