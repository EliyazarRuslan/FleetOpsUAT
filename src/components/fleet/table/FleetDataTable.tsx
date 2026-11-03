'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { TD, TH, rowClickProps } from '@/components/ui/table';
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

function HeaderCell<T>({ col, sort, onSort }: { col: DataColumn<T>; sort?: SortState; onSort?: (key: string) => void }) {
  const cls = cn(col.className, col.stack && STACK_COL[col.stack]);
  if (!col.sortKey || !onSort) return <th scope="col" className={cn(TH, cls)}>{col.label}</th>;
  const active = sort?.key === col.sortKey;
  const sortKey = col.sortKey;
  return (
    <th scope="col" className={cn('label-th p-0 text-left', cls)} aria-sort={active && sort ? ARIA_SORT[sort.dir] : undefined}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        aria-label={`Sort by ${col.label}`}
        className="interactive flex w-full items-center gap-1 whitespace-nowrap px-3 py-2 text-left hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal"
      >
        {col.label}
        <span aria-hidden className={cn('text-xs leading-none', active ? 'text-[var(--color-primary-accessible)]' : 'text-neutral-300')}>
          {active && sort ? SORT_GLYPH[sort.dir] : '⇅'}
        </span>
      </button>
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
}

function BodyRow<T>({ row, columns, stacked, active, onRowClick }: RowProps<T>) {
  const clickable = onRowClick ? rowClickProps(() => onRowClick(row)) : {};
  return (
    <tr
      className={cn('transition-colors', onRowClick && 'cursor-pointer', active ? 'bg-[var(--color-primary-50)]' : 'hover:bg-[var(--color-muted-bg)]')}
      {...clickable}
    >
      {columns.map((col, i) => (
        <td key={col.key} className={cn(TD, 'text-neutral-700', col.className, col.cellClassName, col.stack && STACK_COL[col.stack])}>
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
}

/**
 * The one desktop table for every Fleet data tab: light sortable header,
 * one line per row, stacked low-priority columns below xl/2xl. Phones get
 * the tab's own cards (render them beside this; the table is `md:block`)
 * unless `showOnPhones`.
 */
export default function FleetDataTable<T>({ columns, rows, rowKey, ariaLabel, sort, onSort, onRowClick, activeKey, showOnPhones = false }: FleetDataTableProps<T>) {
  const stacked = columns.filter((c) => c.stack);
  return (
    <div className={cn('crm-list-table overflow-x-auto', showOnPhones ? 'block' : 'hidden md:block')}>
      <table className="w-full text-sm" aria-label={ariaLabel}>
        <thead>
          <tr>
            {columns.map((col) => <HeaderCell key={col.key} col={col} sort={sort} onSort={onSort} />)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((row) => {
            const key = rowKey(row);
            return <BodyRow key={key} row={row} columns={columns} stacked={stacked} active={activeKey === key} onRowClick={onRowClick} />;
          })}
        </tbody>
      </table>
    </div>
  );
}
