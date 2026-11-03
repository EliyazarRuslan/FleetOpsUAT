'use client';

import Select from '@/components/ui/Select';
import { STATUS_OPTIONS } from '../../_lib/constants';

/** "READY_RETURN" → "Ready return": readable label for an off-cycle status. */
function readable(status: string): string {
  const words = status.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

interface JobStatusSelectProps {
  jobId: string;
  status: string;
  /** Plate for the accessible name ("Status for SGX1234A"). */
  vehicleNumber?: string;
  onSave: (id: string, key: string, value: string) => void;
  selectSize?: 'compact' | 'md';
  className?: string;
}

/** Job status picker. Statuses outside the standard cycle (e.g. READY_RETURN)
 *  still get an option, else the control would misreport the value. */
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
      className={className}
    />
  );
}
