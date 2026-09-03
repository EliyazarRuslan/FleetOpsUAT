import type { UnassignedJob } from './types';

interface UnassignedAlertProps {
  unassigned: UnassignedJob[];
}

/** Red callout listing jobs with no driver for the selected date. Hidden when empty. */
export default function UnassignedAlert({ unassigned }: UnassignedAlertProps) {
  if (unassigned.length === 0) return null;

  return (
    <div className="card border-red-200 bg-red-50/30 p-4">
      <p className="text-sm font-semibold text-red-700">{unassigned.length} unassigned jobs</p>
      <div className="mt-2 space-y-1">
        {unassigned.map((j) => (
          <div key={j.id} className="flex items-center gap-3 text-xs text-red-600">
            <span className="font-medium">{j.vehicle}</span>
            <span>{j.title}</span>
            <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs">{j.jobType.replace(/_/g, ' ')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
