'use client';

import RowActions from '@/components/ui/table/RowActions';

/** Statuses a job can be reopened from (back to Pending). */
const REOPENABLE_STATUSES = new Set(['COMPLETED', 'CANCELLED', 'READY_RETURN']);

function reopenTitle(status: string): string {
  return REOPENABLE_STATUSES.has(status)
    ? 'Reopen this job — status back to Pending'
    : 'Only completed, cancelled or ready-to-return jobs can be reopened';
}

function canCancel(status: string): boolean {
  return status !== 'CANCELLED' && status !== 'COMPLETED';
}

function cancelTitle(status: string): string {
  if (status === 'CANCELLED') return 'Job already cancelled';
  if (status === 'COMPLETED') return 'Completed jobs cannot be cancelled — use Reopen Job first';
  return 'Cancel this job';
}

interface JobLifecycleButtonsProps {
  status: string;
  /** Plate, already normalised through `s()` — aria labels only. */
  vehicleNumber: string;
  /** Human slot label — aria labels only. */
  slotLabel: string;
  onReopen: () => void;
  onCancel: () => void;
}

/**
 * Lifecycle actions — moved up from the progress section header so they read
 * as job-level actions. Ready to Return now lives only on the workshop rows
 * (WorkshopScopeEditor).
 */
export default function JobLifecycleButtons({ status, vehicleNumber, slotLabel, onReopen, onCancel }: JobLifecycleButtonsProps) {
  return (
    <div className="flex items-center gap-1.5 pl-2">
      <button
        type="button"
        onClick={onReopen}
        disabled={!REOPENABLE_STATUSES.has(status)}
        className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-surface-raised px-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
        title={reopenTitle(status)}
        aria-label={`Reopen job ${vehicleNumber || ''} (${slotLabel})`}
      >
        Reopen Job
      </button>
      {/* Cancel is destructive and rare — it lives behind "⋮" as a danger
          item; the parent confirms with a reason before anything changes. */}
      <RowActions
        ariaLabel={`More actions for ${vehicleNumber || 'job'} (${slotLabel})`}
        items={[
          {
            label: 'Cancel job',
            danger: true,
            disabled: !canCancel(status),
            ariaLabel: canCancel(status) ? `Cancel job ${vehicleNumber || ''} (${slotLabel})` : cancelTitle(status),
            onClick: onCancel,
          },
        ]}
      />
    </div>
  );
}
