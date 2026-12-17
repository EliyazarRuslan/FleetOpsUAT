'use client';

import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import { CASE_STATUS_FILTER_OPTIONS } from '../_lib/caseStatus';

interface CaseFiltersProps {
  query: string;
  status: string;
  onQuery: (q: string) => void;
  onClearQuery: () => void;
  onStatus: (s: string) => void;
  /** "Breakdown · Non urgent" when every listed case shares those values. */
  uniformNote: string;
}

/** Search (plate / customer / reporter / SRT) and the one-status filter (every status, Cancelled included). */
export default function CaseFilters({ query, status, onQuery, onClearQuery, onStatus, uniformNote }: CaseFiltersProps) {
  return (
    <div data-toolbar className="flex flex-wrap items-center gap-2">
      <SearchInput
        inputSize="md"
        className="w-full sm:w-72"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onClear={onClearQuery}
        placeholder="Search plate, customer, reporter or SRT"
        aria-label="Search recovery cases"
      />
      <Select
        facet
        className="w-full sm:w-48"
        aria-label="Status"
        options={CASE_STATUS_FILTER_OPTIONS}
        value={status}
        onChange={(e) => onStatus(e.target.value)}
      />
      {uniformNote && <span className="text-sm text-neutral-500">All cases shown: {uniformNote}</span>}
    </div>
  );
}
