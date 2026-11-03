import { fmtInt, plural } from '@/lib/format/number';

/** The one page size for dashboard tables (server- and client-paged). */
export { DEFAULT_PAGE_SIZE } from './table/columns';

/** Page numbers to render: a sliding window around the current page with the
 *  first and last pages pinned; `null` marks an ellipsis gap. */
export function pageWindow(page: number, pageCount: number): (number | null)[] {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const inner = [page - 1, page, page + 1].filter((p) => p > 1 && p < pageCount);
  const items: (number | null)[] = [1];
  if (inner[0] !== undefined && inner[0] > 2) items.push(null);
  items.push(...inner);
  const last = inner[inner.length - 1];
  if (last !== undefined && last < pageCount - 1) items.push(null);
  items.push(pageCount);
  return items;
}

export function pageCountFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** "51–100 of 1,234 vehicles". `noun` is the singular form. */
export function pageRange(page: number, pageSize: number, total: number, noun?: string): string {
  const suffix = noun ? ` ${plural(total, noun)}` : '';
  if (total === 0) return `0${suffix}`;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  return `${fmtInt(start)}–${fmtInt(end)} of ${fmtInt(total)}${suffix}`;
}
