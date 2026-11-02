import type { TableViewsConfig } from '@/lib/tableViews/types';

/** Saved views are on for the CCE Fleet Listing tab only; the sibling tabs pass no table id. */
export const FLEET_LISTING_TABLE_ID = 'fleet-cce-listing';

/** Column keys in today's order; sortable keys are the GET /api/fleet whitelist. */
export const FLEET_COLUMN_KEYS = [
  'vehicleNumber', 'customerName', 'model', 'cceOwner', 'backupCce', 'salesman', 'servicingOverdue', 'dispatch',
] as const;
export type FleetColumnKey = (typeof FLEET_COLUMN_KEYS)[number];

const TYPES = new Set(['PV', 'CV', 'BV']);

export function fleetListingViewsConfig(tableId: string): TableViewsConfig {
  return {
    tableId,
    columns: [
      { key: 'vehicleNumber', label: 'Vehicle', defaultWidth: 176, minWidth: 120, pinned: 'start', resizable: true, sortable: true },
      { key: 'customerName', label: 'Customer', defaultWidth: 220, sortable: true },
      { key: 'model', label: 'Model', defaultWidth: 200, sortable: true },
      { key: 'cceOwner', label: 'CCE', defaultWidth: 120, sortable: true },
      { key: 'backupCce', label: 'Backup', defaultWidth: 120, sortable: true },
      { key: 'salesman', label: 'Salesperson', defaultWidth: 140, sortable: true },
      { key: 'servicingOverdue', label: 'Servicing', defaultWidth: 112, sortable: true },
      // The operational action: never hidden, resizable so long button sets fit.
      { key: 'dispatch', label: 'Dispatch', defaultWidth: 224, minWidth: 180, pinned: 'end', resizable: true },
    ],
    // null = the API default (vehicle_no ASC).
    defaultSort: null,
    filters: {
      type: { default: '', validate: (v) => (TYPES.has(v) ? v : null) },
      overdue: { default: '', validate: (v) => (v === 'servicing' ? v : null) },
      cce: { default: '', validate: (v) => { const t = v.trim(); return t && t.length <= 100 ? t : null; } },
    },
  };
}
