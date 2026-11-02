'use client';

import { useState } from 'react';
import { useTableViews, type UseTableViewsResult } from '@/hooks/useTableViews';
import type { ViewSort } from '@/lib/tableViews/schema';
import type { TablePermissions } from '@/lib/tableViews/types';
import { COMMAND_CENTER_VIEWS_CONFIG, toSortState, toViewSort } from './slotTable.columns';
import { nextSort, type SortColumn, type SortState } from './sortJobs';

interface UseSlotTableViewsArgs {
  permissions: TablePermissions;
  enabled: boolean;
  /** Restoring a view waits for the board so a saved PIC is checked against the real list. */
  boardLoading: boolean;
  /** undefined until the board has loaded. */
  pics: readonly string[] | undefined;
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
 * when the view loads or resets; a header click re-sorts only its own panel
 * for the session (dirty only when it differs from the view's default).
 */
export function useSlotTableViews({
  permissions, enabled, boardLoading, pics, picFilter, setPicFilter,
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
    ready: !boardLoading,
    sort: { value: defaultSort, onChange: changeDefault },
    filters: { value: { pic: picFilter }, onChange: (next) => setPicFilter(next.pic ?? '') },
    filterOptions: pics ? { pic: pics } : undefined,
    panelSorts: { values: Object.values(overrides).map(toViewSort), reset: () => setOverrides({}) },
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
