'use client';

import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import type { JobSort, JobStatusFilter } from '../_lib/jobList';

/** Search · Status · Sort by — the bar over every Limousine / Chauffeur job list. */
export interface JobListFilters { search: string; status: JobStatusFilter; sort: JobSort }
export const DEFAULT_JOB_LIST_FILTERS: JobListFilters = { search: '', status: 'all', sort: 'recent' };

const JOB_SORT_OPTIONS: { value: JobSort; label: string }[] = [
  { value: 'recent', label: 'Most recent' },
  { value: 'company', label: 'Company (A–Z)' },
];
const JOB_STATUS_FILTER_OPTIONS: { value: JobStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'assigned', label: 'Assigned' },
];

export default function JobListControls({ idPrefix, value, onChange, showStatus = true }: {
  idPrefix: string; value: JobListFilters; onChange: (next: JobListFilters) => void;
  /** Off for Completed lists — every job there is Completed. */
  showStatus?: boolean;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <Input id={`${idPrefix}-search`} className="min-w-0 flex-1 basis-60" label="Search" type="search" autoComplete="off" value={value.search}
        onChange={(e) => onChange({ ...value, search: e.target.value })} placeholder="Company, date (30 Sep) or time (1405)" />
      {showStatus && <Select id={`${idPrefix}-status`} className="w-40" label="Status" options={JOB_STATUS_FILTER_OPTIONS} value={value.status}
        onChange={(e) => onChange({ ...value, status: e.target.value as JobStatusFilter })} />}
      <Select id={`${idPrefix}-sort`} className="w-44" label="Sort by" options={JOB_SORT_OPTIONS} value={value.sort}
        onChange={(e) => onChange({ ...value, sort: e.target.value as JobSort })} />
    </div>
  );
}
