'use client';

import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import DriverCard, { type JobStatusChange } from './DriverCard';
import type { TrafficData } from './types';

/** Two columns when the list sits below the map; one column in the xl side rail. */
const LIST_GRID = 'grid gap-3 lg:grid-cols-2 xl:grid-cols-1';

function DriverBoardSkeleton() {
  return (
    <output className={LIST_GRID} aria-busy="true" aria-label="Loading driver assignments">
      {[0, 1, 2, 3].map((i) => (
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key
        // Fixed-length 4-slot driver-card skeleton placeholders — positions are intrinsic, never reorder.
        <div key={i} className="card p-4" aria-hidden>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="size-10 animate-pulse rounded-full bg-neutral-100" />
              <div className="space-y-2">
                <div className="h-3 w-32 animate-pulse rounded bg-neutral-100" />
                <div className="h-2.5 w-20 animate-pulse rounded bg-neutral-100" />
              </div>
            </div>
            <div className="hidden gap-1.5 sm:flex">
              <div className="h-5 w-14 animate-pulse rounded-full bg-neutral-100" />
              <div className="h-5 w-14 animate-pulse rounded-full bg-neutral-100" />
            </div>
          </div>
          <div className="mt-3 h-1.5 animate-pulse rounded-full bg-neutral-100" />
          <div className="mt-3 space-y-1.5">
            {[0, 1, 2].map((r) => (
              <div key={r} className="h-8 animate-pulse rounded-lg bg-neutral-50" />
            ))}
          </div>
        </div>
      ))}
    </output>
  );
}

interface DriverBoardProps {
  traffic: TrafficData | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  onStatusChange: JobStatusChange;
}

/** Driver cards grid with its loading / error / empty states. */
export default function DriverBoard({ traffic, isPending, isError, error, onRetry, onStatusChange }: DriverBoardProps) {
  if (isPending) return <DriverBoardSkeleton />;

  if (isError) {
    return (
      <EmptyState
        compact
        tone="error"
        title="Couldn't load driver assignments"
        description={error instanceof Error ? error.message : 'The traffic service returned an error.'}
        action={<Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>}
      />
    );
  }

  if (!traffic || traffic.drivers.length === 0) {
    return <EmptyState compact title="No driver assignments" description="No jobs scheduled for this date. Create jobs from the Command Center." />;
  }

  return (
    <div className={LIST_GRID}>
      {traffic.drivers.map((driver) => (
        <DriverCard key={driver.name} driver={driver} onStatusChange={onStatusChange} />
      ))}
    </div>
  );
}
