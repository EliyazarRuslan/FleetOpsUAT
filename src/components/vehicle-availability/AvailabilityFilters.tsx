'use client';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import type { TabKey } from './types';

interface FilterOption {
  label: string;
  value: string;
}

interface AvailabilityFiltersProps {
  tab: TabKey;
  q: string;
  onQChange: (q: string) => void;
  status: string;
  onStatusChange: (status: string) => void;
  category: string;
  onCategoryChange: (category: string) => void;
  /** Derived from stats.byStatus / stats.byCategory so options always match live data. */
  statusOptions: FilterOption[];
  categoryOptions: FilterOption[];
  hasActiveFilters: boolean;
  onClear: () => void;
  /** False when the combined page supplies the search box (universal search). */
  showSearch?: boolean;
}

export default function AvailabilityFilters({
  tab,
  q,
  onQChange,
  status,
  onStatusChange,
  category,
  onCategoryChange,
  statusOptions,
  categoryOptions,
  hasActiveFilters,
  onClear,
  showSearch = true,
}: AvailabilityFiltersProps) {
  const isLongTerm = tab === 'long-term';

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      {showSearch && (
        <div className="min-w-0 flex-1 sm:min-w-[200px]">
          <Input
            placeholder={isLongTerm ? 'Search plate, replacement for, model, company…' : 'Search plate, replacement for, model, customer…'}
            value={q}
            onChange={(e) => onQChange(e.target.value)}
            aria-label="Search vehicles"
          />
        </div>
      )}
      {!isLongTerm && (
        <>
          <Select
            aria-label="Filter by status"
            options={[{ label: 'All statuses', value: '' }, ...statusOptions]}
            value={status}
            onChange={(e) => onStatusChange(e.target.value)}
            className="sm:w-56"
          />
          <Select
            aria-label="Filter by category"
            options={[{ label: 'All categories', value: '' }, ...categoryOptions]}
            value={category}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="sm:w-56"
          />
        </>
      )}
      {hasActiveFilters && (
        <Button variant="secondary" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
