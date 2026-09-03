import type { TrafficSummaryCounts } from './types';

const SKELETON_LABELS = ['Total Jobs', 'Active Drivers', 'Completed', 'Unassigned'] as const;

interface TrafficSummaryProps {
  summary: TrafficSummaryCounts | undefined;
  isPending: boolean;
}

/** Summary strip — renders skeletons on first load so the page isn't spinner-dominant. */
export default function TrafficSummary({ summary, isPending }: TrafficSummaryProps) {
  if (summary) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-4 text-center">
          <p className="text-2xl font-semibold text-charcoal">{summary.totalJobs}</p>
          <p className="text-xs font-semibold uppercase text-neutral-400">Total Jobs</p>
        </div>
        <div className="card p-4 text-center">
          <p className="text-2xl font-semibold text-charcoal">{summary.totalDrivers}</p>
          <p className="text-xs font-semibold uppercase text-neutral-400">Active Drivers</p>
        </div>
        <div className="card p-4 text-center">
          <p className="text-2xl font-semibold text-emerald-600">{summary.completedCount}</p>
          <p className="text-xs font-semibold uppercase text-neutral-400">Completed</p>
        </div>
        <div className="card p-4 text-center">
          <p className={`text-2xl font-semibold ${summary.unassignedCount > 0 ? 'text-red-600' : 'text-neutral-400'}`}>
            {summary.unassignedCount}
          </p>
          <p className="text-xs font-semibold uppercase text-neutral-400">Unassigned</p>
        </div>
      </div>
    );
  }

  if (!isPending) return null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-hidden>
      {SKELETON_LABELS.map((label) => (
        <div key={label} className="card p-4 text-center">
          <div className="mx-auto h-7 w-10 animate-pulse rounded bg-neutral-100" />
          <p className="mt-2 text-xs font-semibold uppercase text-neutral-400">{label}</p>
        </div>
      ))}
    </div>
  );
}
