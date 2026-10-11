'use client';

import Input from '@/components/ui/Input';

export interface JobCompletedFilterValues {
  q: string;
  from: string;
  to: string;
}

/** Search + job-date range, laid out like the Recovery Completed filter bar. */
export default function JobCompletedFilters({
  filters,
  onChange,
}: {
  filters: JobCompletedFilterValues;
  onChange: (next: JobCompletedFilterValues) => void;
}) {
  return (
    <div className="card flex flex-wrap items-end gap-3 p-3">
      <Input
        value={filters.q}
        onChange={(e) => onChange({ ...filters, q: e.target.value })}
        placeholder="Search vehicle, customer, detail #…"
        aria-label="Search completed jobs"
        className="w-full sm:w-80"
      />
      <Input
        id="job-completed-from"
        label="From"
        type="date"
        value={filters.from}
        max={filters.to || undefined}
        onChange={(e) => onChange({ ...filters, from: e.target.value })}
        className="w-full sm:w-44"
      />
      <Input
        id="job-completed-to"
        label="To"
        type="date"
        value={filters.to}
        min={filters.from || undefined}
        onChange={(e) => onChange({ ...filters, to: e.target.value })}
        className="w-full sm:w-44"
      />
    </div>
  );
}
