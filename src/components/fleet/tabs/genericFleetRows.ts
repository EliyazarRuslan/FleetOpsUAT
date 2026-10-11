import { visibleColumns } from '@/components/ui/table';
import type { ColumnDef } from './genericFleetTypes';

type Row = Record<string, unknown>;

/** Rows where any column contains the (case-insensitive) query. */
export function filterRows(rows: Row[], columns: ColumnDef[], query: string): Row[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => columns.some((col) => {
    const v = row[col.key];
    return v && String(v).toLowerCase().includes(q);
  }));
}

function isBlank(v: unknown): boolean {
  return v == null || v === '';
}

/** Numeric when both values parse as numbers, else locale string; blanks always last. */
export function sortRows(rows: Row[], key: string, dir: 'asc' | 'desc'): Row[] {
  if (!key) return rows;
  return rows.toSorted((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (isBlank(av) || isBlank(bv)) return Number(isBlank(av)) - Number(isBlank(bv));
    const an = Number(av);
    const bn = Number(bv);
    const cmp = !isNaN(an) && !isNaN(bn)
      ? an - bn
      : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
    return dir === 'asc' ? cmp : -cmp;
  });
}

/**
 * Columns worth showing: a read-only column that is empty on every row is
 * dropped. Editable columns always stay so their values can be filled in.
 */
export function shownColumns(columns: ColumnDef[], rows: Row[]): ColumnDef[] {
  const withVisibility = columns.map((col) => ({
    ...col,
    value: (row: Row) => row[col.key],
    hideWhenEmpty: !col.editable && col.kind !== 'plate',
  }));
  const keep = new Set(visibleColumns(withVisibility, rows).map((c) => c.key));
  return columns.filter((c) => keep.has(c.key));
}
