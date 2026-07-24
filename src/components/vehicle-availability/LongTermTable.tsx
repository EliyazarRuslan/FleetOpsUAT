'use client';

import { Fragment, useMemo, useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { availabilityStatusTone } from '@/lib/availabilityStatus';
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
        className="label-th interactive flex w-full items-center gap-1 p-3 text-left"
      >
        {label}
        <span className={active ? 'text-amber-600' : 'text-neutral-300'} aria-hidden>
          {active ? (sort.dir === 1 ? '▲' : '▼') : '⇅'}
        </span>
      </button>
    </th>
  );
}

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
  // Vehicle + Model + Company + DateOut + ContractEnd + Status = 6 always;
  // Colour/ORD/Remarks (xl) + Sales/OBU (lg) responsive — use the max.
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
    <div className="card overflow-hidden">
      {/* Desktop */}
      <div className="crm-list-table rt-scroll rt-sticky-first hidden md:block">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <SortableTh label="Vehicle" sortKey="vehicleNo" sort={sort} onSort={handleSort} />
              <th className="label-th p-3 text-left">Model</th>
              <th className="label-th hidden p-3 text-left xl:table-cell">Colour</th>
              <SortableTh label="Company" sortKey="company" sort={sort} onSort={handleSort} />
              <th className="label-th hidden p-3 text-left lg:table-cell">Sales</th>
              <th className="label-th hidden p-3 text-left xl:table-cell">ORD</th>
              <SortableTh label="Date Out" sortKey="dateOut" sort={sort} onSort={handleSort} />
              <SortableTh label="Contract End" sortKey="contractEndDate" sort={sort} onSort={handleSort} />
              <th className="label-th p-3 text-left">Status</th>
              {onSave && <th className="label-th hidden p-3 text-left xl:table-cell">Remarks</th>}
              <th className="label-th hidden p-3 text-left lg:table-cell">OBU</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {pageRows.map((r) => (
              <Fragment key={r.id}>
              <tr
                className={`cursor-pointer transition-colors ${expandedId === r.id ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`}
                onClick={() => toggleRow(r.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleRow(r.id);
                  }
                }}
                tabIndex={0}
              >
                <td className="px-3 py-2.5 font-bold text-charcoal">
                  <span className="flex items-center gap-1.5">
                    <svg
                      className={`size-3 shrink-0 text-neutral-400 transition-transform ${expandedId === r.id ? 'rotate-90' : ''}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                    {r.vehicleNo}
                  </span>
                </td>
                <td className="max-w-[200px] truncate px-3 py-2.5 text-neutral-600" title={r.makeModel ?? undefined}>
                  {displayText(r.makeModel)}
                </td>
                <td className="hidden truncate px-3 py-2.5 text-neutral-600 xl:table-cell">{displayText(r.colour)}</td>
                <td className="max-w-[220px] truncate px-3 py-2.5 text-neutral-600" title={r.company ?? undefined}>
                  {onSave ? <EditCell row={r} field="company" value={r.company} onSave={onSave} disabled={!canEdit('company')} /> : displayText(r.company)}
                </td>
                <td className="hidden truncate px-3 py-2.5 text-xs uppercase text-neutral-600 lg:table-cell">
                  {onSave ? <EditCell row={r} field="sales" value={r.sales} onSave={onSave} disabled={!canEdit('sales')} /> : displayText(r.sales)}
                </td>
                <td className="hidden px-3 py-2.5 text-neutral-600 xl:table-cell">
                  {onSave ? (
                    <EditDate row={r} field="ordDate" value={r.ordDate} display={displayDate(r.ordDate)} onSave={onSave} disabled={!canEdit('ordDate')} />
                  ) : (
                    displayDate(r.ordDate)
                  )}
                </td>
                <td className="px-3 py-2.5 text-neutral-600">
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
                    <StatusBadge tone={availabilityStatusTone(r.status)} size="sm">
                      {r.status}
                    </StatusBadge>
                  ) : (
                    '—'
                  )}
                </td>
                {onSave && (
                  <td className="hidden max-w-[220px] px-3 py-2.5 xl:table-cell">
                    <RemarksArea row={r} value={r.remarks} onSave={onSave} disabled={!canEdit('remarks')} />
                  </td>
                )}
                <td className="hidden truncate px-3 py-2.5 font-mono text-neutral-500 lg:table-cell">
                  {displayText(r.obuUnit)}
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
              className={`interactive block w-full px-4 py-3 text-left ${expandedId === r.id ? 'bg-amber-50/40' : ''}`}
            >
              <span className="flex items-center gap-2">
                <span className="font-bold text-charcoal">{r.vehicleNo}</span>
                {r.status?.trim() && (
                  <StatusBadge tone={availabilityStatusTone(r.status)} size="sm">
                    {r.status}
                  </StatusBadge>
                )}
              </span>
              <span className="mt-0.5 block truncate text-xs text-neutral-500">{displayText(r.company)}</span>
              <span className="mt-0.5 block text-xs">
                <span className="text-neutral-400">Contract end: </span>
                <span className={contractEndClass(r.contractEndDate)}>{displayDate(r.contractEndDate)}</span>
              </span>
            </button>
            {expandedId === r.id && <AvailabilityRowDetail row={r} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />}
          </div>
        ))}
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
        <p className="text-xs text-neutral-500">
          Page {safePage} of {totalPages} · {sorted.length.toLocaleString()} vehicles
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPage(safePage - 1)}
            disabled={safePage <= 1}
            className="interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPage(safePage + 1)}
            disabled={safePage >= totalPages}
            className="interactive rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
