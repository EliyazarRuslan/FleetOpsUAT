import type { TableViewsConfig } from '@/lib/tableViews/types';
import { FLEET_COLUMNS, type FleetColumn, type FleetColumnKey } from './fleetListingColumns';
import { DUE_OR_OVERDUE } from './servicingStatus';

/** Saved views are on for the CCE fleet listing only (the Idle tab has none). */
export const FLEET_LISTING_TABLE_ID = 'fleet-cce-listing';

/**
 * A column's key inside a saved view: the server sort key where there is one,
 * so views saved before the shared DataTable (vehicleNumber, customerName…)
 * still resolve, and a view's sort key is the URL's `?sort=` value.
 */
export function viewKeyOf(col: Pick<FleetColumn, 'key' | 'sortKey'>): string {
  return col.sortKey ?? col.key;
}

const WIDTH: Record<FleetColumnKey, number> = {
  vehicle: 176, customer: 220, model: 200, cce: 120, backup: 120, salesperson: 140, servicing: 112, dispatch: 224,
};

const TRIMMED = (max: number) => (v: string) => {
  const t = v.trim();
  return t && t.length <= max ? t : null;
};

/**
 * Views store what the listing's URL holds: visible columns, order, widths,
 * `?sort=`/`?dir=` and the filters (type, servicing, CCE, Assigned only).
 * Filters are validated by format only — facet values change with the data.
 */
export const fleetListingViewsConfig: TableViewsConfig = {
  tableId: FLEET_LISTING_TABLE_ID,
  columns: FLEET_COLUMNS.map((c) => ({
    key: viewKeyOf(c),
    label: c.label,
    defaultWidth: WIDTH[c.key],
    ...(c.key === 'vehicle' ? { minWidth: 120, pinned: 'start' as const, resizable: true } : {}),
    // The operational action: never hidden, resizable so long button sets fit.
    ...(c.key === 'dispatch' ? { minWidth: 180, pinned: 'end' as const, resizable: true } : {}),
    sortable: Boolean(c.sortKey),
  })),
  // null = the API default (vehicle_no ASC).
  defaultSort: null,
  filters: {
    type: { default: '', validate: TRIMMED(50) },
    svc: { default: '', validate: TRIMMED(32) },
    cce: { default: '', validate: TRIMMED(100) },
    assigned: { default: '', validate: (v) => (v === '1' || v === '0' ? v : null) },
  },
  // Views saved on the old listing filtered with overdue=servicing, today's
  // "Due or overdue" servicing filter; an explicit svc wins.
  migrateFilters: ({ overdue, ...rest }) =>
    (overdue === 'servicing' && !rest.svc ? { ...rest, svc: DUE_OR_OVERDUE } : rest),
};
