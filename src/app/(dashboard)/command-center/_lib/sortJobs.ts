// Click-to-sort for the slot table headers — client-side only, per panel.
// The board's own order (slot_order from the API) is the "none" state, so
// clearing a sort restores exactly what the planner shipped.
import type { DetailingJob } from './types';
import { normalizeWorkshopScopes } from './workshopScopes';

export type SortDir = 'asc' | 'desc';

export interface SortState {
  column: SortColumn;
  dir: SortDir;
}

export type SortColumn =
  | 'jobPic'
  | 'vehicleNumber'
  | 'company'
  | 'jobScope'
  | 'workshop'
  | 'ccr'
  | 'address'
  | 'jobTime'
  | 'replacementVehicle'
  | 'remarks'
  | 'vehReplRemarks'
  | 'status';

/** Lifecycle order for the Status column — alphabetical would read as noise. */
const STATUS_RANK: Record<string, number> = {
  PENDING: 1,
  IN_PROGRESS: 2,
  WORKSHOP: 3,
  READY_RETURN: 4,
  COMPLETED: 5,
  CANCELLED: 6,
};

const firstPair = (job: DetailingJob, key: 'scope' | 'workshop' | 'ccr'): string => {
  const pairs = normalizeWorkshopScopes(job.workshopScopes);
  return pairs.map((p) => p[key] ?? '').find((v) => v.trim() !== '') ?? '';
};

/** Sort key per column — '' sorts last in both directions. */
const VALUE_OF: Record<SortColumn, (job: DetailingJob) => string> = {
  jobPic: (j) => j.jobPic ?? '',
  vehicleNumber: (j) => j.vehicleNumber ?? '',
  company: (j) => j.company ?? '',
  jobScope: (j) => firstPair(j, 'scope') || (j.jobScope ?? ''),
  workshop: (j) => firstPair(j, 'workshop') || (j.sendToWorkshop ?? ''),
  ccr: (j) => firstPair(j, 'ccr'),
  address: (j) => j.address ?? '',
  jobTime: (j) => j.jobTime ?? '',
  replacementVehicle: (j) => j.replacementVehicle ?? '',
  remarks: (j) => j.remarks ?? '',
  vehReplRemarks: (j) => j.vehReplRemarks ?? '',
  status: (j) => String(STATUS_RANK[j.status] ?? 9),
};

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** New array in the requested order; `null` sort returns the input untouched. */
export function sortJobs<T extends DetailingJob>(jobs: T[], sort: SortState | null): T[] {
  if (!sort) return jobs;
  const value = VALUE_OF[sort.column];
  const factor = sort.dir === 'asc' ? 1 : -1;

  return [...jobs].sort((a, b) => {
    const va = value(a).trim();
    const vb = value(b).trim();
    // Blanks are "no data", not a low value — they stay at the bottom.
    if (va === '' || vb === '') return va === vb ? 0 : va === '' ? 1 : -1;
    return collator.compare(va, vb) * factor;
  });
}

/** Header click cycle: asc → desc → default order. */
export function nextSort(current: SortState | null, column: SortColumn): SortState | null {
  if (current?.column !== column) return { column, dir: 'asc' };
  if (current.dir === 'asc') return { column, dir: 'desc' };
  return null;
}

/** aria-sort value for a header cell. */
export function ariaSortOf(current: SortState | null, column: SortColumn): 'ascending' | 'descending' | 'none' {
  if (current?.column !== column) return 'none';
  return current.dir === 'asc' ? 'ascending' : 'descending';
}
