'use client';

import { BarList } from '@/components/charts';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import type { AccidentsPayload } from '@/lib/managementDashboard/types';
import type { DashState } from '../_lib/dashUrl';
import { CLAIM_SERIES, SEVERITY_SERIES, accidentsHero, monthAria } from '../_lib/accidents.helpers';
import { money, moneyCompact } from '../_lib/format';
import { useDashQuery } from '../_lib/useDashQuery';
import AccidentMonthChart from './AccidentMonthChart';
import DashPanel from './DashPanel';
import DashSectionHeader from './DashSectionHeader';
import { DashError, DashSkeleton } from './DashStates';

function RankedList({ items, empty }: { items: { label: string; count: number }[]; empty: string }) {
  if (items.length === 0) return <EmptyState compact bare title={empty} />;
  return <BarList items={items} />;
}

/**
 * Accidents — incident cases in the window by month and severity, who keeps
 * having them, where they happen and what they cost. Incident cases only
 * (ACC- numbers); the Accident reports on /reports carry the workbooks.
 */
export default function AccidentsTab({ state }: { state: DashState }) {
  const { data, error, isPending, refetch } = useDashQuery<AccidentsPayload>('accidents', state);

  if (isPending) return <DashSkeleton label="Loading accidents" />;
  if (error || !data) return <DashError error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-5">
      <StatStrip items={accidentsHero(data)} hideWhenAllZero={false} />

      <section className="space-y-3">
        <DashSectionHeader title="How often" />
        <DashPanel title="Incidents by month" hint="by accident date">
          <AccidentMonthChart
            rows={data.byMonth}
            series={SEVERITY_SERIES}
            totalKey="incidents"
            integer
            emptyTitle="No incidents in this window"
            ariaLabel={monthAria('Incidents by month', data.byMonth, (r) => r.incidents)}
          />
        </DashPanel>
      </section>

      <section className="space-y-3">
        <DashSectionHeader title="Who and where" />
        <div className="grid gap-4 lg:grid-cols-2">
          <DashPanel title="Repeat drivers" hint="incidents, last 12 months">
            <RankedList items={data.drivers.map((d) => ({ label: d.driver, count: d.incidents }))} empty="No driver named on an incident yet" />
          </DashPanel>
          <DashPanel title="Hotspots" hint="from signed statements">
            <RankedList items={data.hotspots.map((h) => ({ label: h.location, count: h.incidents }))} empty="No signed statement with a location yet" />
          </DashPanel>
        </div>
      </section>

      <section className="space-y-3">
        <DashSectionHeader title="What it costs" />
        <DashPanel title="Accident cost by claim type" hint="SGD, by accident month">
          <AccidentMonthChart
            rows={data.costByMonth}
            series={CLAIM_SERIES}
            totalKey="total"
            format={money}
            axisFormat={moneyCompact}
            emptyTitle="No cost lines in this window"
            ariaLabel={monthAria('Accident cost by month', data.costByMonth, (r) => r.total, money)}
          />
        </DashPanel>
      </section>
    </div>
  );
}
