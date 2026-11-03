'use client';

import { CAT_PALETTE, CHART, GroupedBar, LineChart } from '@/components/charts';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import type { CrewPayload } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import { crewHero } from '../_lib/heroTiles';
import { crewSplitRows, completionPoints } from '../_lib/crew.helpers';
import { completionDetails } from '../_lib/tooltipDetails';
import { useDashQuery } from '../_lib/useDashQuery';
import CrewLeaderboard from './CrewLeaderboard';
import DashPanel from './DashPanel';
import DashSectionHeader from './DashSectionHeader';
import { DashError, DashSkeleton } from './DashStates';

const SPLIT_BARS = [
  { key: 'detailing', label: 'Detailing', color: CAT_PALETTE[1] },
  { key: 'recovery', label: 'Recovery', color: CAT_PALETTE[0] },
];

const identity = (raw: string) => raw;
const readPct = (value: number) => `${value.toFixed(1)}%`;
const tickPct = (value: number) => `${Math.round(value)}%`;

/**
 * Crew Performance — assigned versus completed per CCR / SRT, the category mix
 * behind it, and how completion moved over the window.
 */
export default function CrewTab({ state }: { state: DashState }) {
  const { data, error, isPending, refetch } = useDashQuery<CrewPayload>('crew', state);

  if (isPending) return <DashSkeleton label="Loading crew performance" />;
  if (error || !data) return <DashError error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-5">
      <StatStrip items={crewHero(data)} />

      <section className="space-y-3">
        <DashSectionHeader title="Completed work by crew" />
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <DashPanel title="Completed jobs per crew" hint="detailing vs recovery">
            {data.leaderboard.length > 0
              ? <GroupedBar data={crewSplitRows(data.leaderboard)} xKey="name" bars={SPLIT_BARS} height={300} stacked />
              : <EmptyState compact bare title="No crew activity in this window" />}
          </DashPanel>
          <DashPanel title="Crew completion trend" hint="jobs finished ÷ jobs handled per period">
            {data.completionTrend.length === 0 ? <EmptyState compact bare title="No completion data in this window" /> : <LineChart
              points={completionPoints(data.completionTrend)}
              label="Crew completion percentage over the window"
              formatLabel={identity}
              valueFormat={readPct}
              axisFormat={tickPct}
              color={CHART.emerald}
              fill
              viewWidth={680}
              seriesLabel="Crew completion"
              details={(index) => completionDetails(data.completionTrend[index] ?? {})}
            />}
          </DashPanel>
        </div>
      </section>

      <section className="space-y-3">
        <DashSectionHeader title="Crew leaderboard" />
        <DashPanel
          title="Ranked crew"
          hint={data.partial ? 'worked days / OT shown for full-month windows only' : 'ranked by completed jobs'}
        >
          <CrewLeaderboard rows={data.leaderboard} />
        </DashPanel>
      </section>
    </div>
  );
}
