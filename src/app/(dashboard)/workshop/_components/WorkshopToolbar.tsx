'use client';

import { useId } from 'react';
import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import { GROUP_OPTIONS, type GroupBy } from './workshopJobs';
import type { StatusOption } from './workshopList';

interface WorkshopToolbarProps {
  /** Exactly what the user typed (useSearchQuery `input`). */
  search: string;
  statusFilter: string;
  /** "All statuses" + statuses present in the results, with counts. */
  statusOptions: StatusOption[];
  groupBy: GroupBy;
  onSearchChange: (value: string) => void;
  onSearchClear: () => void;
  onStatusChange: (value: string) => void;
  onGroupByChange: (value: GroupBy) => void;
  onClear: () => void;
}

/** Search + status filter + group-by segmented control for the workshop list. */
export default function WorkshopToolbar({
  search,
  statusFilter,
  statusOptions,
  groupBy,
  onSearchChange,
  onSearchClear,
  onStatusChange,
  onGroupByChange,
  onClear,
}: WorkshopToolbarProps) {
  const searchId = useId();
  const statusFilterId = useId();

  return (
    <div data-toolbar className="card p-3 flex flex-col items-stretch sm:flex-row gap-2">
      <div className="flex-1">
        <SearchInput
          id={searchId}
          inputSize="md"
          aria-label="Search workshop jobs"
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          onClear={onSearchClear}
          placeholder="Search plate, workshop, CCE, notes…"
        />
      </div>
      <div className="sm:w-56">
        <Select
          facet
          id={statusFilterId}
          aria-label="Filter workshop status"
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          options={statusOptions}
        />
      </div>
      <div
        role="group"
        aria-label="Group jobs by"
        className="inline-flex items-center self-start sm:self-auto rounded-lg border border-neutral-200 bg-neutral-50 p-0.5"
      >
        <span className="px-2 text-xs text-neutral-500 whitespace-nowrap">Group by</span>
        {GROUP_OPTIONS.map((o) => (
          <button
            key={o.value || 'none'}
            type="button"
            aria-pressed={groupBy === o.value}
            onClick={() => onGroupByChange(o.value)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink ${groupBy === o.value ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:text-ink'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {(search || statusFilter) && (
        <Button variant="outline" onClick={onClear}>
          Clear
        </Button>
      )}
    </div>
  );
}
