'use client';

import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import type { TabKey } from './types';

interface FilterOption {
  label: string;
  value: string;
  count?: number;
}

interface AvailabilityFiltersProps {
  tab: TabKey;
  /** Status filter key (statusKey) — '' for all. */
  status: string;
  onStatusChange: (statusKey: string) => void;
  category: string;
  onCategoryChange: (category: string) => void;
  /** From statusFilterOptions(stats.byStatus): one option per status, spelling variants merged. */
  statusOptions: FilterOption[];
  categoryOptions: FilterOption[];
  hasActiveFilters: boolean;
  onClear: () => void;
}

/** Status + category filters for an availability register (the search box is the page's universal search). */
export default function AvailabilityFilters({
  tab, status, onStatusChange, category, onCategoryChange, statusOptions, categoryOptions, hasActiveFilters, onClear,
}: AvailabilityFiltersProps) {
  const isLongTerm = tab === 'long-term';
  return (
    <>
      <div className="w-full sm:w-56">
        <Select
          facet
          aria-label="Filter by status"
          selectSize="sm"
          options={[{ label: 'All statuses', value: '' }, ...statusOptions]}
          value={status}
          onChange={(e) => onStatusChange(e.target.value)}
        />
      </div>
      {!isLongTerm && (
        <div className="w-full sm:w-56">
          <Select
            facet
            aria-label="Filter by category"
            selectSize="sm"
            options={[{ label: 'All categories', value: '' }, ...categoryOptions]}
            value={category}
            onChange={(e) => onCategoryChange(e.target.value)}
          />
        </div>
      )}
      {hasActiveFilters && (
        <Button variant="outline" size="sm" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </>
  );
}
