'use client';

import { useTableViews, type UseTableViewsResult } from '@/hooks/useTableViews';
import type { TablePermissions } from '@/lib/tableViews/types';
import type { SlotTableLayout } from '../_components/slot-table/slotColumns';
import { COMMAND_CENTER_VIEWS_CONFIG, SLOT_COLUMN_KEYS, type SlotColumnKey } from './slotTable.columns';

interface UseSlotTableViewsArgs {
  permissions: TablePermissions;
  /** Table view on screen; off = no network, Standard layout. */
  enabled: boolean;
  picFilter: string;
  setPicFilter: (pic: string) => void;
}

export interface SlotTableViewsState {
  views: UseTableViewsResult;
  layout: SlotTableLayout;
}

const NO_SORT = { value: null, onChange: () => {} };
const isSlotKey = (key: string): key is SlotColumnKey => (SLOT_COLUMN_KEYS as readonly string[]).includes(key);

/**
 * Command Center table views, shared by every slot panel and Breakdown Jobs:
 * visible columns, order, widths and the Job PIC filter. Views carry no sort —
 * the CCE's run order (drag) stays authoritative and production's per-panel
 * header sort stays session-only (it already pauses the drag while active).
 *
 * Standard = production's adaptive table (Essential / All columns per panel,
 * responsive columns). A saved view or a width / order change switches every
 * panel to the view's columns with fixed CSP-safe widths.
 */
export function useSlotTableViews({ permissions, enabled, picFilter, setPicFilter }: UseSlotTableViewsArgs): SlotTableViewsState {
  const views = useTableViews({
    config: COMMAND_CENTER_VIEWS_CONFIG,
    permissions,
    enabled,
    sort: NO_SORT,
    filters: { value: { pic: picFilter }, onChange: (next) => setPicFilter(next.pic ?? '') },
  });
  const fixed = enabled && (Boolean(views.activeView) || views.dirtyReasons.some((r) => r === 'columns' || r === 'widths' || r === 'order'));
  const resolved = new Map(enabled ? views.columns.map((c) => [c.key, c] as const) : []);
  return {
    views,
    layout: {
      fixed,
      keys: fixed ? views.columns.map((c) => c.key).filter(isSlotKey) : SLOT_COLUMN_KEYS,
      resolved,
      tableClassName: views.tableClassName,
      onResize: views.setColumnWidth,
      onResetWidth: views.resetColumnWidth,
    },
  };
}
