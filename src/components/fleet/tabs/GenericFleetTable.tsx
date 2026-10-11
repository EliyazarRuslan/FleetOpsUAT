'use client';

import { cn } from '@/lib/utils';
import { PLATE_COL } from '@/components/ui/table';
import GenericCellDisplay from './GenericCellDisplay';
import GenericEditableCell from './GenericEditableCell';
import type { ColumnDef } from './genericFleetTypes';

export type SortDir = 'asc' | 'desc';

/** A `stack` column hides below its breakpoint… */
const STACK_COL: Record<NonNullable<ColumnDef['stack']>, string> = { xl: 'hidden xl:table-cell', '2xl': 'hidden 2xl:table-cell' };
/** …and its value shows under the first cell exactly there. */
const STACK_LINE: Record<NonNullable<ColumnDef['stack']>, string> = { xl: 'xl:hidden', '2xl': '2xl:hidden' };

interface GenericFleetTableProps {
  columns: ColumnDef[];
  items: Record<string, unknown>[];
  sortKey: string;
  sortDir: SortDir;
  onSort: (key: string) => void;
  onSave: (id: string, key: string, val: string) => void;
  canEdit: (field: string) => boolean;
}

function SortHeader({ col, active, dir, onSort }: { col: ColumnDef; active: boolean; dir: SortDir; onSort: (key: string) => void }) {
  return (
    <th className={cn('label-th p-0 text-left', col.kind === 'plate' && PLATE_COL, col.stack && STACK_COL[col.stack])} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => onSort(col.key)}
        className="interactive flex w-full items-center gap-1 whitespace-nowrap px-3 py-2 text-left hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        aria-label={`Sort by ${col.label}`}
      >
        {col.label}
        <span aria-hidden className={cn('text-xs leading-none', active ? 'text-amber-600' : 'text-neutral-300')}>
          {active ? (dir === 'asc' ? '▲' : '▼') : '⇅'}
        </span>
      </button>
    </th>
  );
}

interface CellProps {
  col: ColumnDef;
  item: Record<string, unknown>;
  onSave: GenericFleetTableProps['onSave'];
  canEdit: (field: string) => boolean;
}

/** One value: the inline editor when editable, the display otherwise. */
function CellValue({ col, item, onSave, canEdit }: CellProps) {
  if (col.editable && item.id) {
    return <GenericEditableCell value={item[col.key]} column={col} rowId={String(item.id)} onSave={onSave} disabled={!canEdit(col.key)} />;
  }
  return <GenericCellDisplay column={col} value={item[col.key]} />;
}

/** The `stack` columns' values, labelled, under the row's first cell. */
function StackedValues({ stacked, ...rest }: Omit<CellProps, 'col'> & { stacked: ColumnDef[] }) {
  return stacked.map((col) => (
    <div key={col.key} className={cn('mt-0.5 flex items-baseline gap-1 text-xs', col.stack && STACK_LINE[col.stack])}>
      <span className="shrink-0 text-neutral-400">{col.label}:</span>
      <span className="min-w-0"><CellValue col={col} {...rest} /></span>
    </div>
  ));
}

function BodyCell({ col, stacked, ...rest }: CellProps & { stacked: ColumnDef[] }) {
  const className = cn('px-3 py-2 align-middle text-neutral-700', col.kind === 'plate' && PLATE_COL, col.stack && STACK_COL[col.stack]);
  return (
    <td className={className}>
      <CellValue col={col} {...rest} />
      {stacked.length > 0 && <StackedValues stacked={stacked} {...rest} />}
    </td>
  );
}

/** Desktop table for a generic fleet tab: light sortable header, one line per row. */
export default function GenericFleetTable({ columns, items, sortKey, sortDir, onSort, onSave, canEdit }: GenericFleetTableProps) {
  const stacked = columns.filter((c) => c.stack);
  return (
    <div className="crm-list-table hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {columns.map((col) => <SortHeader key={col.key} col={col} active={sortKey === col.key} dir={sortDir} onSort={onSort} />)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {items.map((item, i) => (
            <tr key={String(item.id ?? i)} className="hover:bg-amber-50/30" /* react-doctor-disable-line react-doctor/no-array-index-as-key -- register rows are keyed by id; index is only the fallback for legacy rows without one (same as before the cleanup) */>
              {columns.map((col, idx) => <BodyCell key={col.key} col={col} item={item} onSave={onSave} canEdit={canEdit} stacked={idx === 0 ? stacked : []} />)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
