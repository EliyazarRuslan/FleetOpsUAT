'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import type { DailyJobsPayload } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import { jobsHero } from '../_lib/heroTiles';
import { useDashQuery } from '../_lib/useDashQuery';
import DashHeatGrid from './DashHeatGrid';
import DashPanel from './DashPanel';
import DashSectionHeader from './DashSectionHeader';
import { DashError, DashSkeleton } from './DashStates';
import DayTable from './DayTable';
import JobsCreatedChart from './JobsCreatedChart';
import OutcomeRatesChart from './OutcomeRatesChart';

/**
 * Daily Jobs — what was created, completed and cancelled per period, plus the
 * weekday × slot pressure map and the per-period table that opens onto the
 * individual jobs.
 */
export default function DailyJobsTab({ state }: { state: DashState }) {
  const { data, error, isPending, refetch } = useDashQuery<DailyJobsPayload>('jobs', state);

  if (isPending) return <DashSkeleton label="Loading daily jobs" />;
  if (error || !data) return <DashError error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-5">
      <StatStrip items={jobsHero(data)} />

      <section className="space-y-3">
        <DashSectionHeader title="Performance overview" />
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <DashPanel title="Jobs created" hint="Detailing and Recovery stacked">
            <JobsCreatedChart buckets={data.buckets} />
          </DashPanel>
          <DashPanel title="Outcome rates" hint="% of jobs created per period">
            <OutcomeRatesChart buckets={data.buckets} />
          </DashPanel>
        </div>
      </section>

      <section className="space-y-3">
        <DashSectionHeader title="When the work lands" />
        <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <DashPanel title="Created by weekday and slot" hint="whole window">
            <DashHeatGrid data={data.slotHeat} label="Jobs created by weekday and time slot" />
          </DashPanel>
          <DashPanel title="Per period" hint={state.grain === 'day' ? 'open a row for the jobs behind it' : 'group by day to open rows'}>
            <DayTable buckets={data.buckets} jobsByBucket={data.jobsByBucket} />
          </DashPanel>
        </div>
      </section>
    </div>
  );
}
