'use client';

import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge from '@/components/ui/StatusBadge';
import { CspDiv } from '@/components/security/Csp';
import { PlateCell } from '@/components/ui/table';
import { statusLabel } from '@/lib/status/statusTone';
import type { Driver, DriverJob } from './types';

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

/** Two lines so it fits the 22rem side list: time · plate · status, then the type badges. */
function DriverJobRow({ job: j, onStatusChange }: DriverJobRowProps) {
  return (
    <li className="rounded-lg bg-neutral-50 px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="w-11 shrink-0 text-xs font-medium tabular-nums text-neutral-500">{j.time}</span>
        <PlateCell plate={j.vehicle} className="min-w-0 flex-1 text-sm" />
        <StatusMenu
          value={j.status}
          trigger={<StatusBadge status={j.status} size="sm" />}
          options={STATUS_OPTIONS[j.status] ?? []}
          onSelect={(val) => onStatusChange(j.id, val)}
          ariaLabel={`Job status for ${j.vehicle}: ${statusLabel(j.status)}. Change status`}
        />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-[3.25rem]">
        <StatusBadge tone="neutral" size="sm">{statusLabel(j.jobType)}</StatusBadge>
        {j.driverType && <StatusBadge status={j.driverType} size="sm" />}
      </div>
    </li>
  );
}

function DriverCounts({ driver }: { driver: Driver }) {
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {driver.pending > 0 && <StatusBadge tone="neutral" size="sm">{driver.pending} pending</StatusBadge>}
      {driver.inProgress > 0 && <StatusBadge tone="info" size="sm">{driver.inProgress} active</StatusBadge>}
      {driver.completed > 0 && <StatusBadge tone="success" size="sm">{driver.completed} done</StatusBadge>}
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
    <article className="card p-4" aria-label={driver.name}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-inverse text-sm font-semibold text-on-inverse" aria-hidden>
            {driver.name.charAt(0)}
          </div>
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink" title={driver.name}>{driver.name}</p>
            <p className="text-xs tabular-nums text-neutral-500">
              {driver.totalJobs} jobs · {completionPct}% done
              {driver.incentiveEarned > 0 && (
                <span className="ml-1 font-medium text-[var(--status-success-fg)]">${driver.incentiveEarned}</span>
              )}
            </p>
          </div>
        </div>
        <DriverCounts driver={driver} />
      </div>

      <div className="mt-3 h-1.5 rounded-full bg-neutral-100" aria-hidden>
        <CspDiv
          className="h-1.5 w-full origin-left rounded-full bg-[var(--color-success)] transition-transform"
          style={{ transform: `scaleX(${completionPct / 100})` }}
        />
      </div>

      <ul className="mt-3 space-y-1.5">
        {driver.jobs.map((j) => (
          <DriverJobRow key={j.id} job={j} onStatusChange={onStatusChange} />
        ))}
      </ul>
    </article>
  );
}
