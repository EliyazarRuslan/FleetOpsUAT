/** Largest page the movement log returns — also the legacy unpaged response size. */
export const MOVEMENT_MAX_PAGE_SIZE = 500;
const DEFAULT_PAGE_SIZE = 100;

export interface MovementPageMeta {
  /** Every matching row, not just this page. */
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

function toInt(value: string | null, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Slice the sorted movement log into one page. Without `page` the response is
 * the legacy first 500 rows (old callers keep working); `meta.total` always
 * carries the true count so a cap is never silent.
 */
export function pageMovementRows<T>(rows: readonly T[], params: URLSearchParams): { data: T[]; meta: MovementPageMeta } {
  const paged = params.has('page');
  const pageSize = paged
    ? Math.min(toInt(params.get('pageSize'), DEFAULT_PAGE_SIZE), MOVEMENT_MAX_PAGE_SIZE)
    : MOVEMENT_MAX_PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(paged ? toInt(params.get('page'), 1) : 1, pageCount);
  const start = (page - 1) * pageSize;
  return { data: rows.slice(start, start + pageSize), meta: { total: rows.length, page, pageSize, pageCount } };
}

/** Columns the movement log can sort by (`?sort=`); anything else keeps the default. */
export const MOVEMENT_SORT_KEYS = ['vehicleNumber', 'movement', 'customer', 'date', 'actor'] as const;
type MovementSortKey = (typeof MOVEMENT_SORT_KEYS)[number];
type Sortable = Record<MovementSortKey, string | null>;

const blank = (v: string | null) => v == null || v.trim() === '';

/**
 * Order the log by `?sort=` / `?dir=` (default: date, newest first). Blank
 * values always sort last, whichever the direction.
 */
export function sortMovementRows<T extends Sortable>(rows: readonly T[], params: URLSearchParams): T[] {
  const raw = params.get('sort');
  const key: MovementSortKey = (MOVEMENT_SORT_KEYS as readonly string[]).includes(raw ?? '') ? (raw as MovementSortKey) : 'date';
  const dir = params.get('dir') ?? (key === 'date' ? 'desc' : 'asc');
  const sign = dir === 'desc' ? -1 : 1;
  return rows.toSorted((a, b) => {
    const av = a[key];
    const bv = b[key];
    if (blank(av) || blank(bv)) return Number(blank(av)) - Number(blank(bv));
    return sign * String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
  });
}
