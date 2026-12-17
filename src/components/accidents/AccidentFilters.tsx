'use client';

import Button from '@/components/ui/Button';
import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import type { AccidentRegister } from '@/lib/accidentCases';
import { sectionOptions as registerSectionOptions } from './accidentLabels';

interface FilterOption {
  label: string;
  value: string;
  /** Rows per option, shown right-aligned in the menu. */
  count?: number;
}

interface AccidentFiltersProps {
  register: AccidentRegister;
  /** Search text as typed. */
  q: string;
  onQChange: (q: string) => void;
  /** Empty the search (× button and Escape). */
  onQClear: () => void;
  section: string;
  onSectionChange: (section: string) => void;
  cce: string;
  onCceChange: (cce: string) => void;
  claimType: string;
  onClaimTypeChange: (claimType: string) => void;
  /** Derived from stats so options always match live data. */
  cceOptions: FilterOption[];
  claimTypeOptions: FilterOption[];
  hasActiveFilters: boolean;
  onClear: () => void;
}

export default function AccidentFilters({
  register,
  q,
  onQChange,
  onQClear,
  section,
  onSectionChange,
  cce,
  onCceChange,
  claimType,
  onClaimTypeChange,
  cceOptions,
  claimTypeOptions,
  hasActiveFilters,
  onClear,
}: AccidentFiltersProps) {
  const sectionOptions = registerSectionOptions(register);

  return (
    <div data-toolbar className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="min-w-0 flex-1 sm:min-w-[200px]">
        <SearchInput
          inputSize="md"
          placeholder="Search plate, MX no, customer, workshop, invoice…"
          value={q}
          onChange={(e) => onQChange(e.target.value)}
          onClear={onQClear}
          aria-label="Search accident cases"
        />
      </div>
      <Select
        facet
        aria-label="Filter by group"
        options={[{ label: 'All groups', value: '' }, ...sectionOptions]}
        value={section}
        onChange={(e) => onSectionChange(e.target.value)}
        className="sm:w-64"
      />
      <Select
        facet
        aria-label="Filter by CCE"
        options={[{ label: 'All CCEs', value: '' }, ...cceOptions]}
        value={cce}
        onChange={(e) => onCceChange(e.target.value)}
        hideWhenFewerThan={2}
        className="sm:w-44"
      />
      <Select
        facet
        aria-label="Filter by claim type"
        options={[{ label: 'All claim types', value: '' }, ...claimTypeOptions]}
        value={claimType}
        onChange={(e) => onClaimTypeChange(e.target.value)}
        hideWhenFewerThan={2}
        className="sm:w-44"
      />
      {hasActiveFilters && (
        <Button variant="secondary" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
