'use client';

import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useTableViews, type UseTableViewsResult } from '@/hooks/useTableViews';
import type { ResolvedColumn } from '@/lib/tableViews/types';
import type { ViewSort } from '@/lib/tableViews/schema';
import type { DataColumn, DataTableLayout } from '../table/FleetDataTable';
import type { ToolbarColumns } from '../table/DataTableToolbar';
import type { useTableUrl } from '../table/useTableUrl';
import { fleetListingViewsConfig, viewKeyOf } from './fleetListing.columns';
import type { FleetColumn } from './fleetListingColumns';

type TableUrl = ReturnType<typeof useTableUrl>;
const FILTER_KEYS = Object.keys(fleetListingViewsConfig.filters);

/** The listing URL's sort as a view sort (null = the API default order). */
function urlSort(url: TableUrl): ViewSort {
  return url.sort.key ? { key: url.sort.key, dir: url.sort.dir } : null;
}

/** The view-tracked filters exactly as the URL holds them ('' = unset). */
function urlFilters(url: TableUrl): Record<string, string> {
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, url.params.get(k) ?? '']));
}

export interface FleetListingViews {
  views: UseTableViewsResult;
  /** The page's columns in the view's order and visibility. */
  order: <T>(columns: DataColumn<T>[]) => DataColumn<T>[];
  layout: DataTableLayout;
  /** The toolbar's Columns chooser, driving the view (one visibility system). */
  toolbarColumns: ToolbarColumns;
}

/**
 * Saved views on the CCE fleet listing, on top of the shared DataTable: a view
 * saves what the URL holds (`?sort=`/`?dir=`, type / servicing / CCE / Assigned
 * only) plus column visibility, order and widths. The Standard view keeps the
 * DataTable's adaptive layout (stacked low-priority columns); a saved view or a
 * width/order change switches to fixed widths with sideways scroll.
 */
export function useFleetListingViews(url: TableUrl, visible: readonly FleetColumn[], enabled: boolean): FleetListingViews {
  const permissions = useModulePermissions('fleet-listing');
  const views = useTableViews({
    config: fleetListingViewsConfig,
    permissions,
    enabled,
    sort: {
      value: urlSort(url),
      onChange: (next) => url.setFilters({ sort: next?.key ?? null, dir: next?.dir === 'desc' ? 'desc' : null }),
    },
    filters: {
      value: urlFilters(url),
      onChange: (next) => url.setFilters(Object.fromEntries(FILTER_KEYS.map((k) => [k, next[k] || null]))),
    },
  });

  // Production key (vehicle, customer…) → resolved view column (vehicleNumber, customerName…).
  const byViewKey = new Map(views.columns.map((c) => [c.key, c]));
  const prodKey = new Map(visible.map((c) => [viewKeyOf(c), c.key]));
  const resolved = new Map<string, ResolvedColumn>(
    views.columns.flatMap((c) => (prodKey.has(c.key) ? [[prodKey.get(c.key)!, c] as const] : [])),
  );
  // Visibility alone stays adaptive: hiding a column just drops it from the DataTable (unlike the slot tables' nth-child Essential rules).
  const fixed = Boolean(views.activeView) || views.dirtyReasons.some((r) => r === 'widths' || r === 'order');

  const order = <T,>(columns: DataColumn<T>[]): DataColumn<T>[] => {
    if (!enabled) return columns;
    const byProdKey = new Map(columns.map((c) => [c.key, c]));
    return views.columns.flatMap((vc) => {
      const key = prodKey.get(vc.key);
      const col = key ? byProdKey.get(key) : undefined;
      return col && byViewKey.has(vc.key) ? [col] : [];
    });
  };

  const choosable = views.managerColumns.filter((c) => c.hideable && !c.locked && prodKey.has(c.key));
  const toolbarColumns: ToolbarColumns = {
    columns: choosable.map((c) => ({ key: c.key, label: c.label })),
    hidden: new Set(choosable.filter((c) => !c.visible).map((c) => c.key)),
    onToggle: (key) => views.setColumnVisible(key, !views.managerColumns.find((c) => c.key === key)?.visible),
    onReset: () => views.setVisibility(() => true),
  };

  return {
    views,
    order,
    layout: { tableClassName: views.tableClassName, columns: resolved, fixed, onResize: views.setColumnWidth, onResetWidth: views.resetColumnWidth },
    toolbarColumns,
  };
}
