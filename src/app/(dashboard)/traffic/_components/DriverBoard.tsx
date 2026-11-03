'use client';

import Link from 'next/link';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import DriverCard, { type JobStatusChange } from './DriverCard';
import type { TrafficData } from './types';

/** Two columns when the list sits below the map; one column in the xl side rail. */
const LIST_GRID = 'grid gap-3 lg:grid-cols-2 xl:grid-cols-1';

/** Navigation styled as a command button — jobs are created on the Command Center. */
const LINK_BUTTON =
  'interactive inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-command-bg)] px-3 text-xs font-medium text-[var(--color-command-fg)] hover:border-[var(--color-primary)] hover:bg-[var(--color-command-hover-bg)] hover:text-[var(--color-primary-accessible)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';

function CreateJobsLink() {
  return (
    <Link href="/command-center" className={LINK_BUTTON}>
      Create jobs
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H18v4.5M18 6l-7.5 7.5M10.5 6H6v12h12v-4.5" />
      </svg>
    </Link>
  );
}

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
    return <EmptyState compact title="No driver assignments" description="No jobs are scheduled for this date. Jobs are created on the Command Center." action={<CreateJobsLink />} />;
  }

  return (
    <div className={LIST_GRID}>
      {traffic.drivers.map((driver) => (
        <DriverCard key={driver.name} driver={driver} onStatusChange={onStatusChange} />
      ))}
    </div>
  );
}
