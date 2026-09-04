'use client';

import type { DailyJobsPayload } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import { jobsHero } from '../_lib/heroTiles';
import { useDashQuery } from '../_lib/useDashQuery';
import DashHeatGrid from './DashHeatGrid';
import DashPanel from './DashPanel';
import DashSectionHeader from './DashSectionHeader';
import { DashError, DashSkeleton } from './DashStates';
import DayTable from './DayTable';
import HeroTiles from './HeroTiles';
import PerformanceOverviewChart from './PerformanceOverviewChart';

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
      <HeroTiles tiles={jobsHero(data)} />

      <section className="space-y-3">
        <DashSectionHeader eyebrow="Volume" title="Performance Overview" />
        <DashPanel title="Jobs created by category" hint="lines read the right axis">
          <PerformanceOverviewChart buckets={data.buckets} />
        </DashPanel>
      </section>

      <section className="space-y-3">
        <DashSectionHeader eyebrow="Pressure" title="When the work lands" />
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <DashPanel title="Created by weekday × slot" hint="whole window">
            <DashHeatGrid data={data.slotHeat} label="Jobs created by weekday and time slot" />
          </DashPanel>
          <DashPanel title="Per period" hint={state.grain === 'day' ? 'open a row for the jobs behind it' : 'switch to Day grain to open rows'}>
            <DayTable buckets={data.buckets} jobsByBucket={data.jobsByBucket} />
          </DashPanel>
        </div>
      </section>
    </div>
  );
}
