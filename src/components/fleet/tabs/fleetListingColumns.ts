import { visibleColumns, type ColumnVisibility } from '@/components/ui/table/columns';
import { cleanCce } from '../cceDisplay';
import type { FleetListingVariant } from './fleetListingQuery';
import type { FleetVehicle } from './fleetListingTypes';

export type FleetColumnKey = 'vehicle' | 'customer' | 'model' | 'cce' | 'backup' | 'salesperson' | 'servicing' | 'dispatch';

export interface FleetColumn extends ColumnVisibility<FleetVehicle> {
  key: FleetColumnKey;
  label: string;
  /** Server sort key; absent = not sortable. */
  sortKey?: string;
  /** Responsive visibility for th + td. */
  className?: string;
}

// Below 2xl the table would outgrow its card (sidebar = 240px), so the model
// stacks under the plate, the salesperson under the customer and the backup
// CCE under the CCE; each gets its own column from 2xl.
export const WIDE_COL = 'hidden 2xl:table-cell';
/** The stacked copies of those values, shown only below 2xl. */
export const BELOW_WIDE = '2xl:hidden';

/** Fleet listing desktop columns. Optional people columns hide when empty on this page. */
export const FLEET_COLUMNS: FleetColumn[] = [
  { key: 'vehicle', label: 'Vehicle', sortKey: 'vehicleNumber' },
  { key: 'customer', label: 'Customer', sortKey: 'customerName' },
  { key: 'model', label: 'Model', sortKey: 'model', className: WIDE_COL },
  { key: 'cce', label: 'CCE', sortKey: 'cceOwner' },
  { key: 'backup', label: 'Backup CCE', sortKey: 'backupCce', className: WIDE_COL, hideWhenEmpty: true, value: (v) => cleanCce(v.backupCce) },
  { key: 'salesperson', label: 'Salesperson', sortKey: 'salesman', className: WIDE_COL, hideWhenEmpty: true, value: (v) => cleanCce(v.salesman) },
  { key: 'servicing', label: 'Servicing', sortKey: 'servicingOverdue' },
  { key: 'dispatch', label: 'Dispatch' },
];

/** Columns that say nothing on the IDLE tab: every row's customer is IDLE, and nobody sells an idle car. */
const IDLE_HIDDEN: ReadonlySet<FleetColumnKey> = new Set(['customer', 'salesperson']);

/** The listing's columns for this tab and page of rows. */
export function fleetColumnsFor(variant: FleetListingVariant, rows: readonly FleetVehicle[]): FleetColumn[] {
  const cols = variant === 'idle' ? FLEET_COLUMNS.filter((c) => !IDLE_HIDDEN.has(c.key)) : FLEET_COLUMNS;
  return visibleColumns(cols, [...rows]);
}
