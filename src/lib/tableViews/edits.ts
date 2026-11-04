import type { ViewColumn } from './schema';
import { clampWidth, isHideable, isPinned, isResizable } from './reconcile';
import type { TableColumnDef, TableViewsConfig, WorkingState } from './types';

/** Pure working-state edits. Each returns a new state, or the same one when the edit is not allowed. */

function columnDef(config: TableViewsConfig, key: string): TableColumnDef | undefined {
  return config.columns.find((c) => c.key === key);
}

export function withColumnVisible(state: WorkingState, config: TableViewsConfig, key: string, visible: boolean): WorkingState {
  const col = columnDef(config, key);
  const entry = state.columns.find((c) => c.key === key);
  if (!col || !entry || !isHideable(col) || entry.visible === visible) return state;
  if (!visible) {
    const othersVisible = state.columns.some((c) => {
      const def = columnDef(config, c.key);
      return c.key !== key && c.visible && def && !isPinned(def);
    });
    if (!othersVisible) return state; // keep at least one data column
  }
  return { ...state, columns: state.columns.map((c) => (c.key === key ? { ...c, visible } : c)) };
}

/** Sets every hideable column's visibility from `pick`. */
export function withVisibility(state: WorkingState, config: TableViewsConfig, pick: (col: TableColumnDef) => boolean): WorkingState {
  const columns = state.columns.map((c) => {
    const def = columnDef(config, c.key);
    return def && isHideable(def) ? { ...c, visible: pick(def) } : c;
  });
  return columns.some((c, i) => c.visible !== state.columns[i].visible) ? { ...state, columns } : state;
}

/** Moves a column among the non-pinned block; `toIndex` is clamped to that block. */
export function withColumnMoved(state: WorkingState, config: TableViewsConfig, key: string, toIndex: number): WorkingState {
  const col = columnDef(config, key);
  if (!col || isPinned(col)) return state;
  const movable = (c: ViewColumn) => {
    const def = columnDef(config, c.key);
    return !!def && !isPinned(def);
  };
  const first = state.columns.findIndex(movable);
  const last = state.columns.length - 1 - [...state.columns].reverse().findIndex(movable);
  const from = state.columns.findIndex((c) => c.key === key);
  if (first < 0 || from < 0) return state;
  const target = Math.min(last, Math.max(first, Math.round(toIndex)));
  if (target === from) return state;
  const columns = [...state.columns];
  const [moved] = columns.splice(from, 1);
  columns.splice(target, 0, moved);
  return { ...state, columns };
}

/** Clamped; a width equal to the column default removes the override. */
export function withColumnWidth(state: WorkingState, config: TableViewsConfig, key: string, width: number | null): WorkingState {
  const col = columnDef(config, key);
  if (!col || !isResizable(col)) return state;
  const next = width === null ? undefined : clampWidth(width, col);
  const effective = next === undefined || next === clampWidth(col.defaultWidth, col) ? undefined : next;
  const entry = state.columns.find((c) => c.key === key);
  if (!entry || entry.width === effective) return state;
  return {
    ...state,
    columns: state.columns.map((c) => {
      if (c.key !== key) return c;
      return effective === undefined ? { key: c.key, visible: c.visible } : { ...c, width: effective };
    }),
  };
}
