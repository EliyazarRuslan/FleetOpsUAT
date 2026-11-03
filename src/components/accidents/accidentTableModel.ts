import type { SectionMeta } from '@/lib/accidentCases';
import type { AccidentRow } from './types';

/** Rows with no section belong to the default backlog group. */
export const DEFAULT_SECTION = 'Active Backlog';

export interface SortState {
  field: keyof AccidentRow;
  dir: 1 | -1;
}

export interface AccidentGroup {
  key: string;
  rows: AccidentRow[];
  /** Rows in this group across every page (the band shows these totals). */
  total: number;
  overdue: number;
}

export function groupKeyOf(row: AccidentRow): string {
  return row.section?.trim() || DEFAULT_SECTION;
}

function isBlank(value: unknown): boolean {
  return value == null || String(value).trim() === '';
}

/** Blank values sort last in both directions; numbers numerically, text naturally. */
export function compareRows(a: AccidentRow, b: AccidentRow, { field, dir }: SortState): number {
  const av = a[field];
  const bv = b[field];
  if (isBlank(av) && isBlank(bv)) return 0;
  if (isBlank(av)) return 1;
  if (isBlank(bv)) return -1;
  if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
  return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

/** Header click cycle: ascending → descending → unsorted. */
export function nextSort(prev: SortState | null, field: keyof AccidentRow): SortState | null {
  if (prev?.field !== field) return { field, dir: 1 };
  return prev.dir === 1 ? { field, dir: -1 } : null;
}

/**
 * Flat display order: groups in register order (unknown sections last,
 * alphabetically), rows inside a group by the active sort. Returns a new array.
 */
export function orderRows(rows: AccidentRow[], sort: SortState | null, sectionOrder: SectionMeta[]): AccidentRow[] {
  const rank = (key: string) => {
    const i = sectionOrder.findIndex((s) => s.key === key);
    return i === -1 ? sectionOrder.length : i;
  };
  return [...rows].sort((a, b) => {
    const ka = groupKeyOf(a);
    const kb = groupKeyOf(b);
    const byGroup = rank(ka) - rank(kb) || ka.localeCompare(kb);
    if (byGroup !== 0) return byGroup;
    return sort ? compareRows(a, b, sort) : 0;
  });
}

/**
 * Split already-ordered page rows into consecutive groups, carrying each
 * group's totals from the full result (`allRows`).
 */
export function groupRows(pageRows: AccidentRow[], allRows: AccidentRow[]): AccidentGroup[] {
  const totals = new Map<string, { total: number; overdue: number }>();
  for (const r of allRows) {
    const key = groupKeyOf(r);
    const t = totals.get(key) ?? { total: 0, overdue: 0 };
    totals.set(key, { total: t.total + 1, overdue: t.overdue + (r.isOverdue ? 1 : 0) });
  }
  const groups: AccidentGroup[] = [];
  for (const r of pageRows) {
    const key = groupKeyOf(r);
    const last = groups[groups.length - 1];
    if (last?.key === key) {
      groups[groups.length - 1] = { ...last, rows: [...last.rows, r] };
    } else {
      const t = totals.get(key) ?? { total: 0, overdue: 0 };
      groups.push({ key, rows: [r], total: t.total, overdue: t.overdue });
    }
  }
  return groups;
}

/** More than one section in the result — only then are group bars worth showing. */
export function hasSeveralGroups(rows: AccidentRow[]): boolean {
  if (rows.length === 0) return false;
  const first = groupKeyOf(rows[0]);
  return rows.some((r) => groupKeyOf(r) !== first);
}
