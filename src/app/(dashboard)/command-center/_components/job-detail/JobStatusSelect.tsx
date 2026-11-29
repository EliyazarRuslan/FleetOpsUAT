'use client';

import Select from '@/components/ui/Select';
import { STATUS_OPTIONS } from '../../_lib/constants';
import { jobStatusTone, type PillTone } from '../../_lib/plannerDisplay';

/** "READY_RETURN" → "Ready return": readable label for an off-cycle status. */
function readable(status: string): string {
  const words = status.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Dot colour per tone — the same six tones as the status pills. */
const DOT: Record<PillTone, string> = {
  neutral: 'bg-[var(--status-neutral-fg)]',
  info: 'bg-[var(--status-info-fg)]',
  success: 'bg-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-fg)]',
  muted: 'bg-[var(--status-muted-fg)]',
};

interface JobStatusSelectProps {
  jobId: string;
  status: string;
  /** Plate for the accessible name ("Status for SGX1234A"). */
  vehicleNumber?: string;
  onSave: (id: string, key: string, value: string) => void;
  selectSize?: 'compact' | 'dense' | 'md';
  className?: string;
}

/** Job status picker with a tone dot. Statuses outside the standard cycle
 *  (e.g. READY_RETURN) still get an option, else the control would misreport. */
export default function JobStatusSelect({ jobId, status, vehicleNumber, onSave, selectSize = 'compact', className }: JobStatusSelectProps) {
  const known = STATUS_OPTIONS.some((o) => o.value === status);
  const options = known ? STATUS_OPTIONS : [{ value: status, label: readable(status) }, ...STATUS_OPTIONS];
  return (
    <Select
      aria-label={`Status for ${vehicleNumber || 'job'}`}
      selectSize={selectSize}
      value={status}
      onChange={(e) => { if (e.target.value !== status) onSave(jobId, 'status', e.target.value); }}
      options={options}
      leading={<span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[jobStatusTone(status)]}`} />}
      className={className}
    />
  );
}
