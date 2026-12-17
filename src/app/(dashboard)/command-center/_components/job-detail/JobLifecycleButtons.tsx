'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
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
  if (status === 'COMPLETED') return 'Completed jobs cannot be cancelled — use Reopen job first';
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
 * as job-level actions. Ready to return now lives only on the workshop rows
 * (WorkshopScopeEditor).
 */
export default function JobLifecycleButtons({ status, vehicleNumber, slotLabel, onReopen, onCancel }: JobLifecycleButtonsProps) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onReopen}
        disabled={!REOPENABLE_STATUSES.has(status)}
        // flat-allow: button
        className={`interactive touch-hit inline-flex h-9 items-center rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm font-medium text-ink hover:bg-[var(--color-muted-bg)] ${DISABLED_CONTROL}`}
        title={reopenTitle(status)}
        aria-label={`Reopen job ${vehicleNumber || ''} (${slotLabel})`}
      >
        Reopen job
      </button>
      {/* Cancel is destructive and rare — it lives behind "⋮" as a danger
          item; the parent confirms with a reason before anything changes. */}
      <RowActions
        size="toolbar"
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
