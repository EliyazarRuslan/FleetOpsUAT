'use client';

import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import Select from '@/components/ui/Select';
import { STATUS_OPTIONS } from './poolTypes';

interface PoolToolbarProps {
  statsLoading: boolean;
  isError: boolean;
  vehicleCount: number;
  canExport: boolean;
  onOpenHistory: () => void;
  onOpenCustody: () => void;
  statusFilter: string;
  onStatusFilter: (status: string) => void;
  readyOnly: boolean;
  onReadyFilter: (ready: boolean) => void;
  onReset: () => void;
  canCreate: boolean;
  onCreate: () => void;
}

/** Pool toolbar — the shared PageHeader lives on the combined page wrapper. */
export default function PoolToolbar({ statsLoading, isError, vehicleCount, canExport, onOpenHistory, onOpenCustody, statusFilter, onStatusFilter, readyOnly, onReadyFilter, onReset, canCreate, onCreate }: PoolToolbarProps) {
  return (
    <div className="card flex flex-wrap items-center gap-2 p-3">
      <div className="w-full sm:w-48">
        <Select aria-label="Filter replacement status" value={statusFilter} onChange={(e) => onStatusFilter(e.target.value)} options={[{ label: 'All statuses', value: '' }, ...STATUS_OPTIONS.map(value => ({ label: value, value }))]} />
      </div>
      <Button variant={readyOnly ? 'primary' : 'outline'} size="sm" aria-pressed={readyOnly} title="Vehicles with a recorded Ready to Return date, including future dates" onClick={() => onReadyFilter(!readyOnly)}>Ready to Return</Button>
      {(statusFilter || readyOnly) && <Button variant="outline" size="sm" onClick={onReset}>Reset filters</Button>}
      <span className="mr-auto text-xs text-neutral-500" aria-live="polite">
        {statsLoading ? 'Loading vehicles…' : isError ? 'Unable to load pool' : `${vehicleCount} matching vehicles`}
      </span>
      {canCreate && <Button variant="primary" size="sm" onClick={onCreate}>+ New Vehicle</Button>}
      <details className="w-full border-t border-[var(--color-warm-border)] pt-2">
        <summary className="interactive min-h-11 cursor-pointer py-3 text-xs font-semibold text-neutral-600">History, driver custody & export</summary>
        <div className="flex flex-wrap gap-2 pb-1">
          <Button variant="secondary" size="sm" onClick={onOpenHistory}>
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Replacement History
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenCustody}>
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
            Driver Custody
          </Button>
          <ExportButton
            items={[{ type: 'replacements', label: 'Replacement Pool' }]}
            disabled={!canExport}
            title={canExport ? undefined : 'Not permitted for your role'}
          />
        </div>
      </details>
      {readyOnly && <p className="w-full text-xs text-neutral-500">Recorded Ready to Return dates, including future dates. This is not an overdue list.</p>}
    </div>
  );
}
