'use client';

import { useId } from 'react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import { statusLabel } from '@/lib/status/statusTone';
import { AVAILABLE_STATUSES, GROUP_OPTIONS, type GroupBy } from './workshopJobs';

interface WorkshopToolbarProps {
  search: string;
  statusFilter: string;
  groupBy: GroupBy;
  onSearchChange: (value: string) => void;
  onStatusChange: (value: string) => void;
  onGroupByChange: (value: GroupBy) => void;
  onClear: () => void;
}

/** Search + status filter + group-by segmented control for the workshop list. */
export default function WorkshopToolbar({
  search,
  statusFilter,
  groupBy,
  onSearchChange,
  onStatusChange,
  onGroupByChange,
  onClear,
}: WorkshopToolbarProps) {
  const searchId = useId();
  const statusFilterId = useId();

  return (
    <div className="card p-3 flex flex-col sm:flex-row gap-2">
      <div className="flex-1">
        <Input
          id={searchId}
          aria-label="Search workshop jobs"
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search vehicle, workshop, type, notes…"
        />
      </div>
      <div className="sm:w-48">
        <Select
          id={statusFilterId}
          aria-label="Filter workshop status"
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          options={[
            { label: 'All statuses', value: '' },
            ...AVAILABLE_STATUSES.map((s) => ({ label: statusLabel(s), value: s })),
          ]}
        />
      </div>
      <div
        role="group"
        aria-label="Group jobs by"
        className="inline-flex items-center self-start sm:self-auto rounded-lg border border-neutral-200 bg-neutral-50 p-0.5"
      >
        <span className="px-2 text-xs text-neutral-400 whitespace-nowrap">Group by</span>
        {GROUP_OPTIONS.map((o) => (
          <button
            key={o.value || 'none'}
            type="button"
            aria-pressed={groupBy === o.value}
            onClick={() => onGroupByChange(o.value)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-charcoal ${groupBy === o.value ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:text-charcoal'}`}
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
