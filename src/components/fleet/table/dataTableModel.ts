/** Pure state helpers behind the fleet DataTable (sort, column visibility). */

export type SortDir = 'asc' | 'desc';

export interface SortState {
  /** '' = the data's own order. */
  key: string;
  dir: SortDir;
}

export const NO_SORT: SortState = { key: '', dir: 'asc' };

/** Header click: a new column sorts ascending; the active one flips. */
export function nextSort(current: SortState, key: string): SortState {
  if (current.key !== key) return { key, dir: 'asc' };
  return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
}

/** `?sort=` / `?dir=` → state; unknown keys (when `allowed` is given) are dropped. */
export function parseSort(sort: string | null, dir: string | null, allowed?: readonly string[]): SortState {
  const key = sort ?? '';
  if (!key || (allowed && !allowed.includes(key))) return NO_SORT;
  return { key, dir: dir === 'desc' ? 'desc' : 'asc' };
}

interface Keyed {
  key: string;
}

/** Every column but the first (the row's identifier stays put). */
export function hideableColumns<C extends Keyed>(columns: readonly C[]): C[] {
  return columns.slice(1);
}

/** Columns left after the viewer's hidden set; the first column always shows. */
export function shownColumns<C extends Keyed>(columns: readonly C[], hidden: ReadonlySet<string>): C[] {
  return columns.filter((c, i) => i === 0 || !hidden.has(c.key));
}

export function toggleKey(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}
