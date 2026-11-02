import type { ViewColumn, ViewSort } from './schema';

export interface TableColumnDef {
  /** Stable id (columnKeySchema); also the sort key when sortable. */
  key: string;
  /** Header text and manager label. */
  label: string;
  /** px */
  defaultWidth: number;
  /** px; default 64, never below ABS_MIN_WIDTH. */
  minWidth?: number;
  /** px; default 640, never above ABS_MAX_WIDTH. */
  maxWidth?: number;
  /** Default true. */
  defaultVisible?: boolean;
  /** Always visible, fixed position. */
  pinned?: 'start' | 'end';
  /** Default true unless pinned. */
  hideable?: boolean;
  sortable?: boolean;
  /** Default true unless pinned 'end' (an actions rail). */
  resizable?: boolean;
  /**
   * Read gate, evaluated with `canDo(action)` once permissions have loaded.
   * Absent = always allowed. Fails closed while permissions load.
   */
  requires?: { action: string };
  /** Header text visually hidden (actions rail). */
  srOnlyLabel?: boolean;
}

export interface FilterSpec {
  /** '' = unset. */
  default: string;
  /** The value if still valid for this user now, else null (dropped and reported). */
  validate: (value: string, ctx: { options?: readonly string[] }) => string | null;
}

export interface TableViewsConfig {
  tableId: string;
  columns: readonly TableColumnDef[];
  defaultSort: ViewSort;
  filters: Readonly<Record<string, FilterSpec>>;
}

export interface ResolvedColumn extends TableColumnDef {
  /** Position in config.columns (stable across hide/reorder) → `.fc-cw-{index}`. */
  index: number;
  /** Effective px, clamped. */
  width: number;
  minWidth: number;
  maxWidth: number;
  resizable: boolean;
  hideable: boolean;
}

export interface WorkingState {
  /** Ordered. */
  columns: ViewColumn[];
  sort: ViewSort;
  filters: Record<string, string>;
}

export interface TablePermissions {
  loaded: boolean;
  canView: boolean;
  canDo: (action: string) => boolean;
}

export type DirtyReason = 'columns' | 'order' | 'widths' | 'sort' | 'filters';
