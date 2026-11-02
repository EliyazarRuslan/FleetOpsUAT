import { ABS_MAX_WIDTH, ABS_MIN_WIDTH, type NamedView, type ViewColumn, type ViewSort } from './schema';
import type {
  DirtyReason, ResolvedColumn, TableColumnDef, TablePermissions, TableViewsConfig, WorkingState,
} from './types';

/**
 * Pure reconciliation between a stored view and the live column config:
 * schema evolution (removed / added columns), permission filtering, width
 * bounds, sort and filter validation, and the canonical snapshot used for
 * unsaved-change detection. Never mutates its inputs.
 */

const DEFAULT_MIN = 64;
const DEFAULT_MAX = 640;

export function columnBounds(col: Pick<TableColumnDef, 'minWidth' | 'maxWidth' | 'defaultWidth'>): { min: number; max: number } {
  // A narrow default (an icon rail) lowers the implicit minimum to itself.
  const min = Math.max(ABS_MIN_WIDTH, Math.round(col.minWidth ?? Math.min(DEFAULT_MIN, col.defaultWidth)));
  const max = Math.min(ABS_MAX_WIDTH, Math.round(col.maxWidth ?? DEFAULT_MAX));
  return { min, max: Math.max(min, max) };
}

/** Integer px inside the column's bounds; NaN/Infinity/non-numbers fall back to the default. */
export function clampWidth(width: unknown, col: Pick<TableColumnDef, 'minWidth' | 'maxWidth' | 'defaultWidth'>): number {
  const { min, max } = columnBounds(col);
  const fallback = Math.min(max, Math.max(min, Math.round(col.defaultWidth)));
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(width)));
}

export const isPinned = (col: TableColumnDef) => col.pinned !== undefined;
export const isHideable = (col: TableColumnDef) => !isPinned(col) && col.hideable !== false;
export const isResizable = (col: TableColumnDef) => col.resizable ?? col.pinned !== 'end';

/** Columns the user may see now. Fails closed: a gated column is excluded until permissions load. */
export function allowedColumnKeys(config: TableViewsConfig, permissions: TablePermissions): Set<string> {
  return new Set(
    config.columns
      .filter((col) => !col.requires || (permissions.loaded && permissions.canDo(col.requires.action)))
      .map((col) => col.key),
  );
}

export interface ReconcileContext {
  allowedKeys: ReadonlySet<string>;
  filterOptions?: Record<string, readonly string[]>;
}

export interface ReconcileResult {
  state: WorkingState;
  notices: string[];
  /** Reconcile altered the saved input (drop / append / clamp / fallback). */
  changed: boolean;
}

type SavedShape = Pick<NamedView, 'columns' | 'sort' | 'filters'>;

function keptSavedColumns(saved: readonly ViewColumn[], config: TableViewsConfig, allowed: ReadonlySet<string>) {
  const byKey = new Map(config.columns.map((c) => [c.key, c]));
  const seen = new Set<string>();
  const kept: ViewColumn[] = [];
  let unknown = 0;
  for (const entry of saved) {
    if (!byKey.has(entry.key)) { unknown += 1; continue; }
    // Permission loss is silent: naming the column would reveal what is hidden.
    if (!allowed.has(entry.key) || seen.has(entry.key)) continue;
    seen.add(entry.key);
    kept.push({ ...entry });
  }
  return { kept, unknown };
}

/** New allowed columns go right after their nearest preceding config neighbour. */
function insertMissing(kept: ViewColumn[], config: TableViewsConfig, allowed: ReadonlySet<string>): ViewColumn[] {
  const out = [...kept];
  config.columns.forEach((col, i) => {
    if (!allowed.has(col.key) || out.some((c) => c.key === col.key)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const pos = out.findIndex((c) => c.key === config.columns[j].key);
      if (pos >= 0) { at = pos + 1; break; }
    }
    out.splice(at, 0, { key: col.key, visible: col.defaultVisible ?? true });
  });
  return out;
}

function arrangeAndClamp(columns: ViewColumn[], config: TableViewsConfig): ViewColumn[] {
  const byKey = new Map(config.columns.map((c) => [c.key, c]));
  const normalized = columns.map((entry): ViewColumn => {
    const col = byKey.get(entry.key)!;
    const visible = isHideable(col) ? entry.visible : true;
    const width = entry.width === undefined || !isResizable(col) ? undefined : clampWidth(entry.width, col);
    const keepWidth = width !== undefined && width !== clampWidth(col.defaultWidth, col);
    return keepWidth ? { key: entry.key, visible, width } : { key: entry.key, visible };
  });
  const start = config.columns.filter((c) => c.pinned === 'start').map((c) => c.key);
  const end = config.columns.filter((c) => c.pinned === 'end').map((c) => c.key);
  const pick = (keys: string[]) => keys.map((k) => normalized.find((c) => c.key === k)).filter((c): c is ViewColumn => !!c);
  const middle = normalized.filter((c) => !start.includes(c.key) && !end.includes(c.key));
  const arranged = [...pick(start), ...middle, ...pick(end)];
  if (middle.length > 0 && !middle.some((c) => c.visible)) {
    return arranged.map((c) => ({ ...c, visible: byKey.get(c.key)!.pinned ? true : (byKey.get(c.key)!.defaultVisible ?? true) }));
  }
  return arranged;
}

function reconcileSort(sort: ViewSort, config: TableViewsConfig, allowed: ReadonlySet<string>): { sort: ViewSort; dropped: boolean } {
  if (sort === null) return { sort: null, dropped: false };
  const col = config.columns.find((c) => c.key === sort.key);
  if (col?.sortable && allowed.has(col.key)) return { sort: { key: sort.key, dir: sort.dir }, dropped: false };
  return { sort: config.defaultSort, dropped: true };
}

function reconcileFilters(saved: Record<string, string>, config: TableViewsConfig, ctx: ReconcileContext) {
  const filters: Record<string, string> = {};
  const notices: string[] = [];
  for (const [key, spec] of Object.entries(config.filters)) {
    const raw = Object.prototype.hasOwnProperty.call(saved, key) ? saved[key] : undefined;
    if (raw === undefined || raw === '') { filters[key] = spec.default; continue; }
    const valid = spec.validate(raw, { options: ctx.filterOptions?.[key] });
    if (valid === null) {
      filters[key] = spec.default;
      notices.push(`Filter "${raw}" is no longer available and was removed.`);
    } else {
      filters[key] = valid;
    }
  }
  return { filters, notices };
}

/** `saved = null` yields the Standard layout. */
export function reconcileView(saved: SavedShape | null, config: TableViewsConfig, ctx: ReconcileContext): ReconcileResult {
  const input: SavedShape = saved ?? { columns: [], sort: config.defaultSort, filters: {} };
  const { kept, unknown } = keptSavedColumns(input.columns, config, ctx.allowedKeys);
  const columns = arrangeAndClamp(insertMissing(kept, config, ctx.allowedKeys), config);
  const sort = reconcileSort(input.sort, config, ctx.allowedKeys);
  const filters = reconcileFilters(input.filters, config, ctx);

  const notices: string[] = [];
  if (saved && unknown > 0) {
    notices.push(`${unknown} saved column${unknown === 1 ? ' no longer exists' : 's no longer exist'} and ${unknown === 1 ? 'was' : 'were'} removed.`);
  }
  if (saved && sort.dropped) notices.push('The saved sort is no longer available; the default order is used.');
  if (saved) notices.push(...filters.notices);

  const state: WorkingState = { columns, sort: sort.sort, filters: filters.filters };
  const changed = saved !== null && (
    JSON.stringify(saved.columns) !== JSON.stringify(columns)
    || JSON.stringify(saved.sort) !== JSON.stringify(state.sort)
    || normalizedFilters(saved.filters) !== normalizedFilters(state.filters)
  );
  return { state, notices, changed };
}

export function buildStandardState(config: TableViewsConfig, allowedKeys: ReadonlySet<string>): WorkingState {
  return reconcileView(null, config, { allowedKeys }).state;
}

/** Visible columns in order, with stable config index and effective width. */
export function resolveColumns(state: WorkingState, config: TableViewsConfig): ResolvedColumn[] {
  return state.columns.flatMap((entry) => {
    const index = config.columns.findIndex((c) => c.key === entry.key);
    if (index < 0 || !entry.visible) return [];
    const col = config.columns[index];
    const { min, max } = columnBounds(col);
    return [{
      ...col,
      index,
      width: clampWidth(entry.width ?? col.defaultWidth, col),
      minWidth: min,
      maxWidth: max,
      resizable: isResizable(col),
      hideable: isHideable(col),
    }];
  });
}

function normalizedFilters(filters: Record<string, string>): string {
  return Object.entries(filters)
    .filter(([, v]) => v !== '')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join('&');
}

const sortText = (sort: ViewSort) => (sort ? `${sort.key}:${sort.dir}` : '-');

function effectiveWidths(state: WorkingState, config: TableViewsConfig): Map<string, number> {
  const byKey = new Map(config.columns.map((c) => [c.key, c]));
  return new Map(state.columns.flatMap((c) => {
    const col = byKey.get(c.key);
    return col ? [[c.key, clampWidth(c.width ?? col.defaultWidth, col)] as const] : [];
  }));
}

/** Canonical string for equality: order, visibility, effective width, sort, non-empty filters. */
export function normalizeSnapshot(state: WorkingState, config: TableViewsConfig): string {
  const widths = effectiveWidths(state, config);
  const cols = state.columns.map((c) => `${c.key}:${c.visible ? 1 : 0}:${widths.get(c.key) ?? ''}`).join(',');
  return `${cols}|${sortText(state.sort)}|${normalizedFilters(state.filters)}`;
}

export function snapshotDiff(a: WorkingState, b: WorkingState, config: TableViewsConfig): DirtyReason[] {
  const reasons: DirtyReason[] = [];
  const visible = (s: WorkingState) => s.columns.filter((c) => c.visible).map((c) => c.key).sort().join(',');
  if (visible(a) !== visible(b)) reasons.push('columns');
  if (a.columns.map((c) => c.key).join(',') !== b.columns.map((c) => c.key).join(',')) reasons.push('order');
  const wa = effectiveWidths(a, config);
  const wb = effectiveWidths(b, config);
  if ([...wa].some(([k, w]) => wb.get(k) !== w) || wa.size !== wb.size) reasons.push('widths');
  if (sortText(a.sort) !== sortText(b.sort)) reasons.push('sort');
  if (normalizedFilters(a.filters) !== normalizedFilters(b.filters)) reasons.push('filters');
  return reasons;
}

export function isSnapshotEqual(a: WorkingState, b: WorkingState, config: TableViewsConfig): boolean {
  return normalizeSnapshot(a, config) === normalizeSnapshot(b, config);
}
