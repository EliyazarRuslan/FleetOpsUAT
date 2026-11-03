/**
 * Table conventions shared by every list page: hide columns that carry no
 * information for the current result, and paginate long lists.
 */

const EMPTY_TEXT = new Set(['', '—', '-', '–']);

export function isEmptyCell(value: unknown): boolean {
  if (value == null) return true;
  return typeof value === 'string' && EMPTY_TEXT.has(value.trim());
}

export interface ColumnVisibility<T> {
  key: string;
  /** The raw value the cell shows — used only to decide visibility. */
  value?: (row: T) => unknown;
  /** Hide when every row is empty / "—". */
  hideWhenEmpty?: boolean;
  /** Hide when every row has the same value (e.g. Category on a filtered list). */
  hideWhenUniform?: boolean;
}

export function isUniformColumn<T>(rows: T[], value: (row: T) => unknown): boolean {
  if (rows.length < 2) return false;
  const first = String(value(rows[0]) ?? '');
  return rows.every((row) => String(value(row) ?? '') === first);
}

/** Columns worth showing for this result. With no rows, every column stays. */
export function visibleColumns<T, C extends ColumnVisibility<T>>(columns: C[], rows: T[]): C[] {
  if (rows.length === 0) return columns;
  return columns.filter((col) => {
    if (!col.value) return true;
    const read = col.value;
    if (col.hideWhenEmpty && rows.every((row) => isEmptyCell(read(row)))) return false;
    if (col.hideWhenUniform && isUniformColumn(rows, read)) return false;
    return true;
  });
}

export const DEFAULT_PAGE_SIZE = 50;

export interface PageSlice<T> {
  page: number;
  pageCount: number;
  rows: T[];
}

/** One page of `items` (1-based), clamping the page into range. */
export function paginate<T>(items: T[], page: number, pageSize = DEFAULT_PAGE_SIZE): PageSlice<T> {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const start = (current - 1) * pageSize;
  return { page: current, pageCount, rows: items.slice(start, start + pageSize) };
}
