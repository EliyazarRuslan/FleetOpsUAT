import type { TableColumnDef, TableViewsConfig } from '@/lib/tableViews/types';
import type { SortColumn } from './sortJobs';

/** One view set for every slot panel (and Breakdown Jobs) on the board. */
export const COMMAND_CENTER_TABLE_ID = 'command-center-table';

export type SlotColumnKey = SortColumn | 'actions';

/** The slot table's columns in production order (run-order handle excluded). */
export const SLOT_COLUMN_KEYS: readonly SlotColumnKey[] = [
  'jobPic', 'vehicleNumber', 'company', 'jobScope', 'workshop', 'ccr', 'address', 'jobTime',
  'replacementVehicle', 'remarks', 'vehReplRemarks', 'status', 'actions',
];

type DataDef = Omit<TableColumnDef, 'key'>;

/**
 * Widths for the fixed layout. defaultVisible:false = production's
 * "Essential columns" set, so a fresh view starts from what Standard shows.
 * Nothing is sortable inside a view: the lanes keep production's run order
 * (drag) and per-panel header sort, neither of which a view saves.
 */
const DATA_COLUMNS: Record<SortColumn, DataDef> = {
  jobPic: { label: 'Job PIC', defaultWidth: 112 },
  vehicleNumber: { label: 'Vehicle', defaultWidth: 136, hideable: false },
  company: { label: 'Company', defaultWidth: 176, defaultVisible: false },
  jobScope: { label: 'Job scope', defaultWidth: 220 },
  workshop: { label: 'Workshop', defaultWidth: 160, defaultVisible: false },
  ccr: { label: 'CCR/SRT', defaultWidth: 160 },
  address: { label: 'Address', defaultWidth: 200, defaultVisible: false },
  jobTime: { label: 'Job time', defaultWidth: 88 },
  replacementVehicle: { label: 'Repl. vehicle', defaultWidth: 160 },
  remarks: { label: 'Remarks', defaultWidth: 180, defaultVisible: false },
  vehReplRemarks: { label: 'Veh repl remarks', defaultWidth: 180, defaultVisible: false },
  status: { label: 'Status', defaultWidth: 112, hideable: false },
};

const isDataColumn = (key: SlotColumnKey): key is SortColumn => key !== 'actions';

export const COMMAND_CENTER_VIEWS_CONFIG: TableViewsConfig = {
  tableId: COMMAND_CENTER_TABLE_ID,
  columns: [
    ...SLOT_COLUMN_KEYS.filter(isDataColumn).map((key) => ({ key, sortable: false, ...DATA_COLUMNS[key] })),
    { key: 'actions', label: 'Actions', defaultWidth: 56, pinned: 'end', hideable: false, resizable: false, srOnlyLabel: true },
  ],
  // The board's own run order; views never carry a sort.
  defaultSort: null,
  filters: {
    // Format only. The PIC list comes from the day's board, so checking a
    // saved PIC against it would drop the filter (and dirty the view) on
    // every date without jobs for that PIC.
    pic: { default: '', validate: (v) => { const t = v.trim(); return t && t.length <= 100 ? t : null; } },
  },
};
