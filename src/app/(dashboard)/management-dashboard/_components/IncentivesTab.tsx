'use client';

import { AreaTrend, CAT_PALETTE, CHART, Donut } from '@/components/charts';
import type { IncentivesPayload } from '@/lib/managementDashboard/types';
import { fmtMonthLabel } from '@/lib/monthUtils';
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
import HeroTiles from './HeroTiles';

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
      <HeroTiles tiles={incentivesHero(data)} />

      <section className="space-y-3">
        <DashSectionHeader eyebrow="Payout" title={`Incentives — ${fmtMonthLabel(data.month)}`} />
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <DashPanel title="Payout per crew" hint="detailing · recovery · roster duty">
            <CrewIncentiveBars crew={data.crew} />
          </DashPanel>
          <div className="space-y-4">
            <DashPanel title="Where the money goes" hint="roster duty carved out of recovery">
              <Donut items={splitSlices(data.split)} colorFn={sliceColor} centerLabel="PAYOUT" valueFormat={money} label="Incentive payout split" />
            </DashPanel>
            <DashPanel title="Six-month trend" hint="detailing and recovery stack to the month total">
              <AreaTrend series={trendSeries(data.trend)} keys={TREND_KEYS} period="month" valueFormat={money} axisFormat={money} formatLabel={fmtMonthLabel} fill viewWidth={640} />
            </DashPanel>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <DashSectionHeader eyebrow="Detail" title="Per-crew ledger figures" />
        <DashPanel title="Crew payout" hint="sorted by total">
          <CrewIncentiveTable crew={data.crew} />
        </DashPanel>
      </section>
    </div>
  );
}
