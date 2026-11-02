'use client';

import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge from '@/components/ui/StatusBadge';
import { STATUS_TONES, type Driver, type DriverJob } from './types';
import { CspDiv } from '@/components/security/Csp';


export type JobStatusChange = (jobId: string, status: string) => void;

/** Status transitions a driver may trigger from the board, keyed by current status. */
const STATUS_OPTIONS: Record<string, { value: string; label: string }[]> = {
  PENDING: [{ value: 'IN_PROGRESS', label: 'Start' }],
  IN_PROGRESS: [
    { value: 'COMPLETED', label: 'Complete' },
    { value: 'PENDING_QC', label: 'Send to QC' },
  ],
};

interface DriverJobRowProps {
  job: DriverJob;
  onStatusChange: JobStatusChange;
}

function DriverJobRow({ job: j, onStatusChange }: DriverJobRowProps) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2">
      <span className="text-xs font-medium text-neutral-500 w-12">{j.time}</span>
      <span className="text-xs font-medium text-ink truncate flex-1">{j.vehicle}</span>
      {j.driverType && (
        <StatusBadge status={j.driverType} size="sm" />
      )}
      <StatusBadge tone="neutral" size="sm">{j.jobType.replace(/_/g, ' ')}</StatusBadge>
      <StatusMenu
        value={j.status}
        trigger={
          <StatusBadge tone={STATUS_TONES[j.status] ?? 'neutral'} size="sm">
            {j.status.replace(/_/g, ' ')}
          </StatusBadge>
        }
        options={STATUS_OPTIONS[j.status] ?? []}
        onSelect={(val) => onStatusChange(j.id, val)}
        ariaLabel={`Job status: ${j.status}. Click to change.`}
      />
    </div>
  );
}

interface DriverCardProps {
  driver: Driver;
  onStatusChange: JobStatusChange;
}

/** One driver's day: header with counts, completion bar, and their job list. */
export default function DriverCard({ driver, onStatusChange }: DriverCardProps) {
  const completionPct = driver.totalJobs > 0 ? Math.round((driver.completed / driver.totalJobs) * 100) : 0;

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-full bg-charcoal text-sm font-semibold text-white">
            {driver.name.charAt(0)}
          </div>
          <div>
            <p className="font-semibold text-ink">{driver.name}</p>
            <p className="text-xs text-neutral-500">
              {driver.totalJobs} jobs • {completionPct}% done
              {driver.incentiveEarned > 0 && <span className="ml-1 text-[var(--status-success-fg)] font-medium">${driver.incentiveEarned}</span>}
            </p>
          </div>
        </div>
        <div className="flex gap-1.5">
          {driver.pending > 0 && <StatusBadge tone="neutral" size="sm">{driver.pending} pending</StatusBadge>}
          {driver.inProgress > 0 && <StatusBadge tone="info" size="sm">{driver.inProgress} active</StatusBadge>}
          {driver.completed > 0 && <StatusBadge tone="success" size="sm">{driver.completed} done</StatusBadge>}
        </div>
      </div>

      {/* Progress bar */}
      <div className="mt-3 h-1.5 rounded-full bg-neutral-100">
        <CspDiv className="h-1.5 w-full origin-left rounded-full bg-emerald-500 transition-transform" style={{ transform: `scaleX(${completionPct / 100})` }} />
      </div>

      {/* Job list */}
      <div className="mt-3 space-y-1.5">
        {driver.jobs.map((j) => (
          <DriverJobRow key={j.id} job={j} onStatusChange={onStatusChange} />
        ))}
      </div>
    </div>
  );
}
