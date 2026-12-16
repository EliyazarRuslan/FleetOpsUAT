'use client';

import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { statusDisplay } from '@/components/vehicle-availability/statusVocabulary';
import { STATUS_OPTIONS } from './poolTypes';

interface PoolFiltersProps {
  statusFilter: string;
  onStatusFilter: (status: string) => void;
  readyOnly: boolean;
  onReadyFilter: (ready: boolean) => void;
  onReset: () => void;
}

/** Pool filters for the tab frame's toolbar: status · ready to return · reset. */
export function PoolFilters({ statusFilter, onStatusFilter, readyOnly, onReadyFilter, onReset }: PoolFiltersProps) {
  return (
    <>
      <div className="w-full sm:w-56">
        <Select
          facet
          aria-label="Filter replacement status"
          selectSize="sm"
          value={statusFilter}
          onChange={(e) => onStatusFilter(e.target.value)}
          options={[{ label: 'All statuses', value: '' }, ...STATUS_OPTIONS.map((value) => ({ label: statusDisplay(value), value }))]}
        />
      </div>
      <Button variant={readyOnly ? 'primary' : 'outline'} size="sm" aria-pressed={readyOnly} title="Vehicles with a recorded ready-to-return date, including future dates" onClick={() => onReadyFilter(!readyOnly)}>Ready to return</Button>
      {(statusFilter || readyOnly) && <Button variant="outline" size="sm" onClick={onReset}>Reset filters</Button>}
    </>
  );
}

interface PoolToolsProps {
  readyOnly: boolean;
  onOpenHistory: () => void;
  onOpenCustody: () => void;
}

/** Secondary pool tools under the toolbar: replacement history · driver custody. */
export function PoolTools({ readyOnly, onOpenHistory, onOpenCustody }: PoolToolsProps) {
  return (
    <>
      {readyOnly && <p className="text-xs text-neutral-500">Recorded ready-to-return dates, including future dates. This is not an overdue list.</p>}
      <details className="border-t border-[var(--color-warm-border)] pt-2">
        <summary className="interactive min-h-11 cursor-pointer py-3 text-xs font-semibold text-neutral-600">History & driver custody</summary>
        <div className="flex flex-wrap gap-2 pb-1">
          <Button variant="secondary" size="sm" onClick={onOpenHistory}>
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Replacement history
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenCustody}>
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
            Driver custody
          </Button>
        </div>
      </details>
    </>
  );
}
