'use client';

import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';

interface PoolToolbarProps {
  statsLoading: boolean;
  isError: boolean;
  vehicleCount: number;
  canExport: boolean;
  onOpenHistory: () => void;
  onOpenCustody: () => void;
}

/** Pool toolbar — the shared PageHeader lives on the combined page wrapper. */
export default function PoolToolbar({ statsLoading, isError, vehicleCount, canExport, onOpenHistory, onOpenCustody }: PoolToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <span className="mr-auto text-xs text-neutral-500">
        {statsLoading ? '— vehicles' : isError ? 'Unable to load pool' : `${vehicleCount} vehicles in the pool`}
      </span>
      <Button variant="secondary" size="md" onClick={onOpenHistory}>
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        Replacement History
      </Button>
      <Button variant="secondary" size="md" onClick={onOpenCustody}>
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
  );
}
