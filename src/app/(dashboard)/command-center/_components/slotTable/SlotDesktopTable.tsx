'use client';

import { Fragment, type ReactNode } from 'react';
import ResizableTh from '@/components/table-views/ResizableTh';
import type { UseTableViewsResult } from '@/hooks/useTableViews';
import type { DetailingJob, GhostJob } from '../../_lib/types';
import { ariaSortOf, type SortColumn, type SortState } from '../../_lib/sortJobs';
import type { SlotColumnKey } from '../../_lib/slotTable.columns';
import { SortHeaderButton } from '../SortableTh';
import { JOB_CELLS, ghostCells, type JobCellContext } from './JobCells';

/** What a slot panel needs from the page-level useTableViews. */
export type SlotTableViews = Pick<UseTableViewsResult, 'columns' | 'tableClassName' | 'setColumnWidth' | 'resetColumnWidth' | 'managerColumns'>;

interface SlotDesktopTableProps {
  rows: DetailingJob[];
  ghosts: GhostJob[];
  tableViews: SlotTableViews;
  sort: SortState | null;
  onSort: (column: SortColumn) => void;
  /** The inline new-job row (or false), given the visible column count. */
  newJobRow: (colSpan: number) => ReactNode;
  rowClassName: (job: DetailingJob, isExpanded: boolean) => string;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  cellContext: (isExpanded: boolean) => JobCellContext;
  detail: (job: DetailingJob) => ReactNode;
}

/**
 * Desktop (md+) slot table rendered from the page's visible columns. Widths
 * come from the shared nonced class on <table> plus `fc-cw-N` per cell.
 */
export default function SlotDesktopTable({
  rows, ghosts, tableViews, sort, onSort, newJobRow, rowClassName, expandedId, setExpandedId, cellContext, detail,
}: SlotDesktopTableProps) {
  const { columns } = tableViews;
  const tableWidth = columns.reduce((sum, c) => sum + c.width, 0);
  const total = tableViews.managerColumns.length;

  return (
    <table className={`hidden md:table text-xs ${tableViews.tableClassName}`}>
      <caption className="px-3 py-2 text-left text-xs text-neutral-500">
        {`Showing ${columns.length} of ${total} columns · Select a vehicle row for full job details.`}
      </caption>
      <thead>
        <tr className="bg-neutral-50/80">
          {columns.map((c) => (
            <ResizableTh
              key={c.key}
              column={c}
              tableWidth={tableWidth}
              onResize={tableViews.setColumnWidth}
              onResetWidth={tableViews.resetColumnWidth}
              ariaSort={c.sortable ? ariaSortOf(sort, c.key as SortColumn) : undefined}
              className={c.srOnlyLabel ? 'label-th p-3 text-right' : 'label-th p-0 text-left'}
            >
              {c.srOnlyLabel
                ? <span className="sr-only">{c.label}</span>
                : <SortHeaderButton column={c.key as SortColumn} label={c.label} sort={sort} onSort={onSort} />}
            </ResizableTh>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {newJobRow(columns.length)}
        {rows.map((j) => {
          const isExpanded = expandedId === j.id;
          const ctx = cellContext(isExpanded);
          const toggle = () => setExpandedId(isExpanded ? null : j.id);
          return (
            <Fragment key={j.id}>
              <tr
                className={rowClassName(j, isExpanded)}
                onClick={toggle}
                // Keyboard parity with the click target: no dedicated expand
                // button in the row, so the row itself is focusable. Keys from
                // inner controls (cell buttons) are ignored via the target check.
                tabIndex={0}
                aria-expanded={isExpanded}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle();
                  }
                }}
              >
                {columns.map((c) => JOB_CELLS[c.key as SlotColumnKey](j, ctx, `fc-cw-${c.index}`))}
              </tr>
              {isExpanded && (
                <tr>
                  <td colSpan={columns.length} className="p-0" onClick={(e) => e.stopPropagation()}>
                    {detail(j)}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
        {/* Ghost rows — jobs that sat here but were carried forward.
            Read-only tombstones so the day's history stays truthful. */}
        {ghosts.map((g) => (
          <tr key={`ghost-${g.id}`} className="bg-neutral-50/70 text-neutral-400">
            {ghostCells(g, columns)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
