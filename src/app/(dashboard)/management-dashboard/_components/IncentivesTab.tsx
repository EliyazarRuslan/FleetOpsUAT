'use client';

import { AreaTrend, CAT_PALETTE, CHART, Donut } from '@/components/charts';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import { fmtMonth } from '@/lib/format/date';
import type { IncentivesPayload } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import { money } from '../_lib/format';
import { incentivesHero } from '../_lib/heroTiles';
import { splitSlices, trendSeries } from '../_lib/incentives.helpers';
import { useDashQuery } from '../_lib/useDashQuery';
import CrewIncentiveBars from './CrewIncentiveBars';
import CrewIncentiveTable from './CrewIncentiveTable';
import DashPanel from './DashPanel';
import DashSectionHeader from './DashSectionHeader';
import { DashError, DashSkeleton } from './DashStates';

const SPLIT_COLOR: Record<string, string> = {
  Detailing: CAT_PALETTE[1],
  Recovery: CAT_PALETTE[0],
  'Roster duty': CAT_PALETTE[4],
};

const TREND_KEYS = [
  { key: 'detailing', label: 'Detailing', color: CAT_PALETTE[1] },
  { key: 'recovery', label: 'Recovery', color: CAT_PALETTE[0] },
];

const sliceColor = (label: string) => SPLIT_COLOR[label] ?? CHART.neutral;

/**
 * Incentives — the month's payout per CCR / SRT, read from the same ledger the
 * Incentives page renders. Nothing is recomputed here.
 */
export default function IncentivesTab({ state }: { state: DashState }) {
  const { data, error, isPending, refetch } = useDashQuery<IncentivesPayload>('incentives', state);

  if (isPending) return <DashSkeleton label="Loading incentives" />;
  if (error || !data) return <DashError error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-5">
      <StatStrip items={incentivesHero(data)} />

      <section className="space-y-3">
        <DashSectionHeader title={`Incentives, ${fmtMonth(data.month)}`} />
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <DashPanel title="Payout per crew" hint="detailing · recovery · roster duty">
            <CrewIncentiveBars crew={data.crew} />
          </DashPanel>
          <div className="space-y-4">
            <DashPanel title="Where the money goes" hint="month total incl. planned roster duty">
              {data.split.detailing + data.split.recovery + data.split.rosterDuty > 0
                ? <Donut items={splitSlices(data.split)} colorFn={sliceColor} centerLabel="Payout" valueFormat={money} label="Incentive payout split" />
                : <EmptyState compact bare title="No payout this month" />}
            </DashPanel>
            <DashPanel title="Six-month trend" hint="detailing and recovery stack to the month total">
              {data.trend.length > 0
                ? <AreaTrend series={trendSeries(data.trend)} keys={TREND_KEYS} period="month" valueFormat={money} axisFormat={money} formatLabel={fmtMonth} fill viewWidth={640} />
                : <EmptyState compact bare title="No payout history yet" />}
            </DashPanel>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <DashSectionHeader title="Per-crew ledger figures" />
        <DashPanel title="Crew payout" hint="month total incl. planned roster duty · sorted by total">
          <CrewIncentiveTable crew={data.crew} month={data.month} />
        </DashPanel>
      </section>
    </div>
  );
}
