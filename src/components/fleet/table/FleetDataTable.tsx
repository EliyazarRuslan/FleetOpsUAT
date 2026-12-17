'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { TD, TH, rowClickProps } from '@/components/ui/table';
import ResizableTh from '@/components/table-views/ResizableTh';
import type { ResolvedColumn } from '@/lib/tableViews/types';
import type { SortDir, SortState } from './dataTableModel';

/**
 * One column of the fleet DataTable. `cell` renders the value (inline
 * editors included); `sortKey` makes the header a sort button; `stack`
 * hides the column below that breakpoint and shows its value, labelled,
 * under the row's first cell instead (so registers fit their card at 1024px).
 */
export interface DataColumn<T> {
  key: string;
  label: string;
  cell: (row: T) => ReactNode;
  sortKey?: string;
  /** Responsive / width classes for both th and td. */
  className?: string;
  /** Extra td-only classes (colour, wrapping). */
  cellClassName?: string;
  stack?: 'xl' | '2xl';
}

const STACK_COL: Record<NonNullable<DataColumn<unknown>['stack']>, string> = { xl: 'hidden xl:table-cell', '2xl': 'hidden 2xl:table-cell' };
const STACK_LINE: Record<NonNullable<DataColumn<unknown>['stack']>, string> = { xl: 'xl:hidden', '2xl': '2xl:hidden' };

const SORT_GLYPH: Record<SortDir, string> = { asc: '▲', desc: '▼' };
const ARIA_SORT: Record<SortDir, 'ascending' | 'descending'> = { asc: 'ascending', desc: 'descending' };

/**
 * Saved-view layout (CSP-safe widths): the table carries one nonced width
 * class, each th/td its `fc-cw-{index}` column class, and headers get a
 * resize separator. Responsive stacking is off — the user chose the columns.
 */
export interface DataTableLayout {
  tableClassName: string;
  /** Resolved view column per DataColumn key. */
  columns: ReadonlyMap<string, ResolvedColumn>;
  /** Fixed widths in force (a saved view or a width/order edit); false = adaptive Standard. */
  fixed: boolean;
  onResize: (key: string, width: number) => void;
  onResetWidth: (key: string) => void;
}

function SortButton<T>({ col, sort, onSort }: { col: DataColumn<T> & { sortKey: string }; sort?: SortState; onSort: (key: string) => void }) {
  const active = sort?.key === col.sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(col.sortKey)}
      aria-label={`Sort by ${col.label}`}
      className="interactive dashboard-touch flex w-full items-center gap-1 whitespace-nowrap px-3 py-2 text-left hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
    >
      {col.label}
      <span aria-hidden className={cn('text-xs leading-none', active ? 'text-[var(--color-primary-accessible)]' : 'text-neutral-500')}>
        {active && sort ? SORT_GLYPH[sort.dir] : '⇅'}
      </span>
    </button>
  );
}

interface HeaderCellProps<T> {
  col: DataColumn<T>;
  sort?: SortState;
  onSort?: (key: string) => void;
  layout?: DataTableLayout;
  tableWidth: number;
}

function ResizableHeaderCell<T>({ col, sort, onSort, layout, tableWidth, viewCol }: HeaderCellProps<T> & { layout: DataTableLayout; viewCol: ResolvedColumn }) {
  const sortable = col.sortKey && onSort ? { ...col, sortKey: col.sortKey } : null;
  const ariaSort = sortable && sort?.key === sortable.sortKey ? ARIA_SORT[sort.dir] : undefined;
  const adaptive = layout.fixed ? '' : cn(col.className, col.stack && STACK_COL[col.stack]);
  return (
    <ResizableTh
      column={viewCol}
      tableWidth={tableWidth}
      onResize={layout.onResize}
      onResetWidth={layout.onResetWidth}
      ariaSort={ariaSort}
      className={cn(sortable ? 'label-th p-0 text-left' : TH, adaptive)}
    >
      {sortable && onSort ? <SortButton col={sortable} sort={sort} onSort={onSort} /> : col.label}
    </ResizableTh>
  );
}

function HeaderCell<T>(props: HeaderCellProps<T>) {
  const { col, sort, onSort, layout } = props;
  const viewCol = layout?.columns.get(col.key);
  if (layout && viewCol) return <ResizableHeaderCell {...props} layout={layout} viewCol={viewCol} />;
  const cls = cn(col.className, col.stack && STACK_COL[col.stack]);
  if (!col.sortKey || !onSort) return <th scope="col" className={cn(TH, cls)}>{col.label}</th>;
  const active = sort?.key === col.sortKey;
  return (
    <th scope="col" className={cn('label-th p-0 text-left', cls)} aria-sort={active ? ARIA_SORT[sort.dir] : undefined}>
      <SortButton col={{ ...col, sortKey: col.sortKey }} sort={sort} onSort={onSort} />
    </th>
  );
}

function StackedValues<T>({ row, stacked }: { row: T; stacked: DataColumn<T>[] }) {
  return stacked.map((col) => (
    <div key={col.key} className={cn('mt-0.5 flex items-baseline gap-1 text-xs', col.stack && STACK_LINE[col.stack])}>
      <span className="shrink-0 text-neutral-500">{col.label}:</span>
      <span className="min-w-0">{col.cell(row)}</span>
    </div>
  ));
}

interface RowProps<T> {
  row: T;
  columns: DataColumn<T>[];
  stacked: DataColumn<T>[];
  active: boolean;
  onRowClick?: (row: T) => void;
  layout?: DataTableLayout;
}

/** Column classes for a cell: the view's width class, or the adaptive responsive ones. */
function columnClass<T>(col: DataColumn<T>, layout?: DataTableLayout): string {
  const viewCol = layout?.columns.get(col.key);
  const width = viewCol ? `fc-cw-${viewCol.index}` : '';
  if (layout?.fixed) return width;
  return cn(width, col.className, col.stack && STACK_COL[col.stack]);
}

function BodyRow<T>({ row, columns, stacked, active, onRowClick, layout }: RowProps<T>) {
  const clickable = onRowClick ? rowClickProps(() => onRowClick(row)) : {};
  return (
    <tr
      className={cn('transition-colors', onRowClick && 'cursor-pointer', active ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]')}
      {...clickable}
    >
      {columns.map((col, i) => (
        <td key={col.key} className={cn(TD, 'text-neutral-700', columnClass(col, layout), col.cellClassName)}>
          {col.cell(row)}
          {i === 0 && stacked.length > 0 && <StackedValues row={row} stacked={stacked} />}
        </td>
      ))}
    </tr>
  );
}

export interface FleetDataTableProps<T> {
  columns: DataColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Accessible name of the table, e.g. "OBU records". */
  ariaLabel: string;
  sort?: SortState;
  onSort?: (key: string) => void;
  /** Whole-row click (opens a detail drawer); nested controls don't trigger it. */
  onRowClick?: (row: T) => void;
  activeKey?: string | null;
  /** Keep the table on phones (scrolls sideways) when the tab has no card layout. */
  showOnPhones?: boolean;
  /** Saved views: widths, resize handles; columns arrive already ordered/filtered. */
  layout?: DataTableLayout;
}

/**
 * The one desktop table for every Fleet data tab: light sortable header,
 * one line per row, stacked low-priority columns below xl/2xl. Phones get
 * the tab's own cards (render them beside this; the table is `md:block`)
 * unless `showOnPhones`.
 */
export default function FleetDataTable<T>({ columns, rows, rowKey, ariaLabel, sort, onSort, onRowClick, activeKey, showOnPhones = false, layout }: FleetDataTableProps<T>) {
  // Fixed view widths stack nothing: every chosen column keeps its own cell.
  const stacked = layout?.fixed ? [] : columns.filter((c) => c.stack);
  const tableWidth = layout ? columns.reduce((sum, c) => sum + (layout.columns.get(c.key)?.width ?? 0), 0) : 0;
  return (
    <div className={cn('crm-list-table overflow-x-auto', showOnPhones ? 'block' : 'hidden md:block')}>
      <table className={cn('text-sm', layout?.fixed ? layout.tableClassName : 'w-full')} aria-label={ariaLabel}>
        <thead>
          <tr>
            {columns.map((col) => <HeaderCell key={col.key} col={col} sort={sort} onSort={onSort} layout={layout} tableWidth={tableWidth} />)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((row) => {
            const key = rowKey(row);
            return <BodyRow key={key} row={row} columns={columns} stacked={stacked} active={activeKey === key} onRowClick={onRowClick} layout={layout} />;
          })}
        </tbody>
      </table>
    </div>
  );
}
