'use client';

import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { DEFAULT_JOB_LIST_FILTERS, type JobListFilters, type JobSort, type JobStatusFilter } from '../_lib/jobList';
import DateRangePicker from './DateRangePicker';

export { DEFAULT_JOB_LIST_FILTERS, type JobListFilters };

const JOB_SORT_OPTIONS: { value: JobSort; label: string }[] = [
  { value: 'nearest', label: 'Job date (nearest)' },
  { value: 'recent', label: 'Most recently created' },
  { value: 'company', label: 'Company (A–Z)' },
];
const JOB_STATUS_FILTER_OPTIONS: { value: JobStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'farm-out', label: 'Farm-Out Assigned' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'completed', label: 'Completed' },
];
/** A Completed job's later stages, from its Maximo invoice. */
const INVOICE_STATUS_FILTER_OPTIONS: { value: JobStatusFilter; label: string }[] = [
  { value: 'invoice-created', label: 'Invoice Created' },
  { value: 'invoice-billed', label: 'Invoice Billed' },
];

/** Time range · Status · Company · Job ID · Sort by — the bar over every Limousine / Chauffeur job list.
 *  `invoiceStages`: Status also offers Invoice Created / Invoice Billed (lists whose rows carry their Maximo invoice). */
export default function JobListControls({ idPrefix, value, onChange, invoiceStages = false }: {
  idPrefix: string; value: JobListFilters; onChange: (next: JobListFilters) => void; invoiceStages?: boolean;
}) {
  const set = (patch: Partial<JobListFilters>) => onChange({ ...value, ...patch });
  const statusOptions = invoiceStages ? [...JOB_STATUS_FILTER_OPTIONS, ...INVOICE_STATUS_FILTER_OPTIONS] : JOB_STATUS_FILTER_OPTIONS;
  return (
    <div data-toolbar className="mt-3 flex flex-wrap items-end gap-3">
      <DateRangePicker id={`${idPrefix}-range`} value={{ from: value.dateFrom, to: value.dateTo }}
        onChange={({ from, to }) => set({ dateFrom: from, dateTo: to })} />
      <Select facet id={`${idPrefix}-status`} className="w-44" label="Status" options={statusOptions} value={value.status}
        onChange={(e) => set({ status: e.target.value as JobStatusFilter })} />
      <Input id={`${idPrefix}-company`} className="min-w-0 flex-1 basis-48" label="Company" type="search" autoComplete="off" value={value.company}
        onChange={(e) => set({ company: e.target.value })} placeholder="Search company" />
      <Input id={`${idPrefix}-job-id`} className="w-40" label="Job ID" type="search" autoComplete="off" inputMode="numeric" value={value.jobId}
        onChange={(e) => set({ jobId: e.target.value })} />
      <Select id={`${idPrefix}-sort`} className="w-52" label="Sort by" options={JOB_SORT_OPTIONS} value={value.sort}
        onChange={(e) => set({ sort: e.target.value as JobSort })} />
    </div>
  );
}
