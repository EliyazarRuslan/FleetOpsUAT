'use client';

import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import SkeletonRow from '@/components/ui/SkeletonRow';
import SkeletonCard from '@/components/ui/SkeletonCard';
import WorkshopJobsTable, { JobsTableHead, type JobRowActions } from './WorkshopJobsTable';
import WorkshopJobCards from './WorkshopJobCards';
import { notPermitted, type DisplayGroup, type WorkshopListPhase } from './workshopJobs';

interface WorkshopJobsListProps {
  phase: WorkshopListPhase;
  errorMessage: string;
  isFiltering: boolean;
  canCheckIn: boolean;
  groups: DisplayGroup[];
  actions: JobRowActions;
  onRetry: () => void;
  onClearFilters: () => void;
  onCheckIn: () => void;
}

function LoadingSkeleton() {
  return (
    <div className="card overflow-hidden p-0">
      {/* Desktop skeleton table — gold list-page header band */}
      <div className="crm-list-table hidden md:block rt-scroll rt-sticky-last-auto">
        <table className="w-full text-sm" aria-hidden role="presentation">
          <JobsTableHead />
          <tbody className="divide-y divide-neutral-100">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonRow key={i} cols={9} />
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile skeleton cards */}
      <div className="md:hidden p-3 space-y-3" aria-hidden role="presentation">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    </div>
  );
}

function EmptyJobs({ isFiltering, canCheckIn, onClearFilters, onCheckIn }: Pick<WorkshopJobsListProps, 'isFiltering' | 'canCheckIn' | 'onClearFilters' | 'onCheckIn'>) {
  if (isFiltering) {
    return (
      <EmptyState
        tone="neutral"
        title="No jobs match your filters"
        description="Clear filters to see all workshop jobs."
        action={
          <Button variant="outline" onClick={onClearFilters}>
            Clear filters
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      title="No workshop jobs"
      description="Check in a vehicle to create one."
      action={
        <Button
          variant="outline"
          onClick={onCheckIn}
          disabled={!canCheckIn}
          title={notPermitted(canCheckIn)}
        >
          + Check In Vehicle
        </Button>
      }
    />
  );
}

/** Error → loading → empty → table+cards gate for the workshop job list. */
export default function WorkshopJobsList({
  phase,
  errorMessage,
  isFiltering,
  canCheckIn,
  groups,
  actions,
  onRetry,
  onClearFilters,
  onCheckIn,
}: WorkshopJobsListProps) {
  if (phase === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load workshop jobs"
        description={errorMessage}
        action={<Button variant="secondary" onClick={onRetry}>Retry</Button>}
      />
    );
  }
  if (phase === 'loading') return <LoadingSkeleton />;
  if (phase === 'empty') {
    return <EmptyJobs isFiltering={isFiltering} canCheckIn={canCheckIn} onClearFilters={onClearFilters} onCheckIn={onCheckIn} />;
  }
  return (
    <div className="card overflow-hidden p-0">
      <WorkshopJobsTable groups={groups} actions={actions} />
      <WorkshopJobCards groups={groups} actions={actions} />
    </div>
  );
}
