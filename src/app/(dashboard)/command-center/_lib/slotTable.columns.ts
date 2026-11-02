import type { TableColumnDef, TableViewsConfig } from '@/lib/tableViews/types';
import type { ViewSort } from '@/lib/tableViews/schema';
import type { SortColumn, SortState } from './sortJobs';

/** One view set for every slot panel (and Breakdown Jobs) on the board. */
export const COMMAND_CENTER_TABLE_ID = 'command-center-table';

type SortableDef = Omit<TableColumnDef, 'key' | 'sortable'>;

/**
 * Every SortColumn must appear here (Record typing), so a new sortable
 * column cannot be forgotten. defaultVisible:false = today's "Essential
 * columns" set; Standard view equals the old default.
 */
const SORTABLE_COLUMNS: Record<SortColumn, SortableDef> = {
  jobPic: { label: 'Job PIC', defaultWidth: 112 },
  vehicleNumber: { label: 'Vehicle', defaultWidth: 128 },
  company: { label: 'Company', defaultWidth: 176 },
  jobScope: { label: 'Job Scope', defaultWidth: 220 },
  workshop: { label: 'Workshop', defaultWidth: 160, defaultVisible: false },
  ccr: { label: 'CCR/SRT', defaultWidth: 160 },
  address: { label: 'Address', defaultWidth: 200, defaultVisible: false },
  jobTime: { label: 'Job Time', defaultWidth: 80 },
  replacementVehicle: { label: 'Repl. Vehicle', defaultWidth: 160 },
  remarks: { label: 'Remarks', defaultWidth: 180, defaultVisible: false },
  vehReplRemarks: { label: 'Veh Repl Remarks', defaultWidth: 180, defaultVisible: false },
  status: { label: 'Status', defaultWidth: 96 },
};

export type SlotColumnKey = SortColumn | 'actions';

export const SLOT_COLUMN_KEYS: readonly SlotColumnKey[] = [
  'jobPic', 'vehicleNumber', 'company', 'jobScope', 'workshop', 'ccr', 'address', 'jobTime',
  'replacementVehicle', 'remarks', 'vehReplRemarks', 'status', 'actions',
];

const isSortColumn = (key: string): key is SortColumn => Object.hasOwn(SORTABLE_COLUMNS, key);

export const COMMAND_CENTER_VIEWS_CONFIG: TableViewsConfig = {
  tableId: COMMAND_CENTER_TABLE_ID,
  columns: [
    ...SLOT_COLUMN_KEYS.filter(isSortColumn).map((key) => ({ key, sortable: true, ...SORTABLE_COLUMNS[key] })),
    { key: 'actions', label: 'Actions', defaultWidth: 56, pinned: 'end', hideable: false, resizable: false, srOnlyLabel: true },
  ],
  // null = the board's own slot order.
  defaultSort: null,
  filters: {
    // Format only. The PIC list comes from the day's board, so checking a
    // saved PIC against it would drop the filter (and dirty the view) on
    // every date without jobs for that PIC.
    pic: { default: '', validate: (v) => { const t = v.trim(); return t && t.length <= 100 ? t : null; } },
  },
};

export function toSortState(sort: ViewSort): SortState | null {
  return sort && isSortColumn(sort.key) ? { column: sort.key, dir: sort.dir } : null;
}

export function toViewSort(sort: SortState | null): ViewSort {
  return sort ? { key: sort.column, dir: sort.dir } : null;
}
