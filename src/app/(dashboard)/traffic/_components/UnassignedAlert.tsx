import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell, TruncCell } from '@/components/ui/table';
import { statusLabel } from '@/lib/status/statusTone';
import type { UnassignedJob } from './types';

interface UnassignedAlertProps {
  unassigned: UnassignedJob[];
}

/** Callout listing jobs with no driver for the selected date. Hidden when empty. */
export default function UnassignedAlert({ unassigned }: UnassignedAlertProps) {
  if (unassigned.length === 0) return null;

  return (
    <section
      aria-label="Unassigned jobs"
      className="card border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)]/30 p-4"
    >
      <p className="text-sm font-semibold text-[var(--status-danger-fg)]">
        {unassigned.length} unassigned {unassigned.length === 1 ? 'job' : 'jobs'}
      </p>
      <ul className="mt-2 space-y-1">
        {unassigned.map((j) => (
          <li key={j.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <PlateCell plate={j.vehicle} />
            <span className="min-w-0 max-w-full flex-1"><TruncCell text={j.title} className="text-neutral-700" /></span>
            <StatusBadge tone="neutral" size="sm">{statusLabel(j.jobType)}</StatusBadge>
          </li>
        ))}
      </ul>
    </section>
  );
}
