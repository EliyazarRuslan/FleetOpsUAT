'use client';

import { useState } from 'react';
import { useTableViews, type UseTableViewsResult } from '@/hooks/useTableViews';
import type { ViewSort } from '@/lib/tableViews/schema';
import type { TablePermissions } from '@/lib/tableViews/types';
import { COMMAND_CENTER_VIEWS_CONFIG, toSortState } from './slotTable.columns';
import { nextSort, type SortColumn, type SortState } from './sortJobs';

interface UseSlotTableViewsArgs {
  permissions: TablePermissions;
  enabled: boolean;
  picFilter: string;
  setPicFilter: (pic: string) => void;
}

export interface SlotTableViewsState {
  views: UseTableViewsResult;
  /** The view's default sort (the working value, edited in the manager). */
  defaultSort: { value: ViewSort; onChange: (next: ViewSort) => void };
  panelSort: (panelKey: string) => SortState | null;
  sortPanel: (panelKey: string) => (column: SortColumn) => void;
}

/**
 * Command Center table views. Columns, order, widths and the PIC filter are
 * page-level and shared by every slot panel. Sort stays per panel and
 * client-side: a view carries a default sort that every panel starts from
 * when a view is applied, discarded or reset. A header click re-sorts only
 * its own panel for the session: it is never saved, never marks the view
 * unsaved and survives Save/Update. The PIC filter is checked for format
 * only (the PIC list is per date).
 */
export function useSlotTableViews({
  permissions, enabled, picFilter, setPicFilter,
}: UseSlotTableViewsArgs): SlotTableViewsState {
  const [defaultSort, setDefaultSort] = useState<ViewSort>(null);
  // Panels without an entry follow the default sort; null = board order.
  const [overrides, setOverrides] = useState<Readonly<Record<string, SortState | null>>>({});

  const changeDefault = (next: ViewSort) => {
    setDefaultSort(next);
    setOverrides({});
  };

  const views = useTableViews({
    config: COMMAND_CENTER_VIEWS_CONFIG,
    permissions,
    enabled,
    sort: { value: defaultSort, onChange: changeDefault },
    filters: { value: { pic: picFilter }, onChange: (next) => setPicFilter(next.pic ?? '') },
    onApplied: () => setOverrides({}),
  });

  const effective = (key: string, from: Readonly<Record<string, SortState | null>>) =>
    (Object.hasOwn(from, key) ? from[key] : toSortState(defaultSort));

  return {
    views,
    defaultSort: { value: defaultSort, onChange: changeDefault },
    panelSort: (key) => effective(key, overrides),
    sortPanel: (key) => (column) => setOverrides((prev) => ({ ...prev, [key]: nextSort(effective(key, prev), column) })),
  };
}
