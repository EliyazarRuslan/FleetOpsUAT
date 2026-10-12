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
