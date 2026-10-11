'use client';

import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import { STAGE_FILTER_OPTIONS } from '../_lib/caseView';

interface CaseFiltersProps {
  query: string;
  stage: string;
  onQuery: (q: string) => void;
  onStage: (s: string) => void;
  /** "Breakdown · Non urgent" when every listed case shares those values. */
  uniformNote: string;
}

/** Search (plate / customer / reporter / SRT) and the SRT pool stage filter. */
export default function CaseFilters({ query, stage, onQuery, onStage, uniformNote }: CaseFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchInput
        inputSize="md"
        className="w-full sm:w-72"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Search plate, customer or reporter"
        aria-label="Search recovery cases"
      />
      <Select
        className="w-full sm:w-48"
        aria-label="Status"
        options={STAGE_FILTER_OPTIONS}
        value={stage}
        onChange={(e) => onStage(e.target.value)}
      />
      {uniformNote && <span className="text-sm text-neutral-500">All cases shown: {uniformNote}</span>}
    </div>
  );
}
