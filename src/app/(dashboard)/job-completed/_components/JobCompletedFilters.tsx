'use client';

import { useState } from 'react';
import SearchInput from '@/components/ui/SearchInput';
import { DateField } from '@/components/ui/form/DateField';
import FormField from '@/components/ui/form/FormField';
import { dateRangeError } from './dateRange';

export interface JobDateRange {
  from: string;
  to: string;
}

interface Props {
  search: { input: string; onChange: (text: string) => void; clear: () => void };
  range: JobDateRange;
  /** Called only with a valid range (From on or before To). */
  onRange: (next: JobDateRange) => void;
  /** Show only jobs that are part of a Back-To-Back. */
  backToBack: boolean;
  onBackToBack: (on: boolean) => void;
}

/**
 * Search + job-date range. A From later than To shows an error and is not
 * applied, so the list never runs an impossible range.
 */
export default function JobCompletedFilters({ search, range, onRange, backToBack, onBackToBack }: Props) {
  // Only an invalid edit is held locally; a valid one goes straight to the URL.
  const [invalid, setInvalid] = useState<JobDateRange | null>(null);
  const draft = invalid ?? range;
  const error = dateRangeError(draft.from, draft.to);

  const change = (next: JobDateRange) => {
    if (dateRangeError(next.from, next.to)) {
      setInvalid(next);
      return;
    }
    setInvalid(null);
    onRange(next);
  };

  return (
    <search data-toolbar className="card flex flex-wrap items-start gap-3 p-3">
      <FormField label="Search" htmlFor="job-completed-search" className="w-full sm:w-80">
        <SearchInput
          id="job-completed-search"
          inputSize="md"
          value={search.input}
          onChange={(e) => search.onChange(e.target.value)}
          onClear={search.clear}
          placeholder="Vehicle, customer, detail #…"
        />
      </FormField>
      <DateField
        id="job-completed-from"
        label="Job date from"
        value={draft.from}
        max={draft.to || undefined}
        onChange={(from) => change({ ...draft, from })}
        className="w-full sm:w-44"
      />
      <DateField
        id="job-completed-to"
        label="Job date to"
        value={draft.to}
        min={draft.from || undefined}
        onChange={(to) => change({ ...draft, to })}
        error={error}
        className="w-full sm:w-52"
      />
      <label
        htmlFor="job-completed-b2b"
        className="flex min-h-10 items-center gap-2 self-end text-sm text-ink"
      >
        <input
          id="job-completed-b2b"
          type="checkbox"
          checked={backToBack}
          onChange={(e) => onBackToBack(e.target.checked)}
          className="size-4 rounded border-neutral-300"
        />
        Back-To-Back only
      </label>
    </search>
  );
}
