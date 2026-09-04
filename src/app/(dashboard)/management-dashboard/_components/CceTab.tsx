'use client';

import type { CcePayload } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import { cceHero } from '../_lib/heroTiles';
import { useDashQuery } from '../_lib/useDashQuery';
import CceLeaderboard from './CceLeaderboard';
import DashHeatGrid from './DashHeatGrid';
import DashPanel from './DashPanel';
import DashSectionHeader from './DashSectionHeader';
import { DashError, DashSkeleton } from './DashStates';
import HeroTiles from './HeroTiles';
import ManpowerChart from './ManpowerChart';

/**
 * CCE Productivity — how many jobs each customer care executive raised, and
 * whether output tracked headcount.
 */
export default function CceTab({ state }: { state: DashState }) {
  const { data, error, isPending, refetch } = useDashQuery<CcePayload>('cce', state);

  if (isPending) return <DashSkeleton label="Loading CCE productivity" />;
  if (error || !data) return <DashError error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-5">
      <HeroTiles tiles={cceHero(data)} />

      <section className="space-y-3">
        <DashSectionHeader eyebrow="Manpower" title="Manpower vs Productivity" />
        <DashPanel title="Active CCE and jobs per head" hint="line reads the right axis">
          <ManpowerChart points={data.manpower} />
        </DashPanel>
      </section>

      <section className="space-y-3">
        <DashSectionHeader eyebrow="People" title="Who raised the work" />
        <DashPanel title="Leaderboard" hint="ranked by jobs in window">
          <CceLeaderboard rows={data.leaderboard} />
        </DashPanel>
        <DashPanel title="CCE × period" hint="jobs raised">
          <DashHeatGrid data={data.matrix} label="Jobs raised by CCE and period" />
        </DashPanel>
      </section>
    </div>
  );
}
