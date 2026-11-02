import type { UnassignedJob } from './types';

interface UnassignedAlertProps {
  unassigned: UnassignedJob[];
}

/** Red callout listing jobs with no driver for the selected date. Hidden when empty. */
export default function UnassignedAlert({ unassigned }: UnassignedAlertProps) {
  if (unassigned.length === 0) return null;

  return (
    <div className="card border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/30 p-4">
      <p className="text-sm font-semibold text-[var(--status-danger-fg)]">{unassigned.length} unassigned jobs</p>
      <div className="mt-2 space-y-1">
        {unassigned.map((j) => (
          <div key={j.id} className="flex items-center gap-3 text-xs text-[var(--status-danger-fg)]">
            <span className="font-medium">{j.vehicle}</span>
            <span>{j.title}</span>
            <span className="rounded bg-[var(--status-danger-bg)] px-1.5 py-0.5 text-xs">{j.jobType.replace(/_/g, ' ')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
