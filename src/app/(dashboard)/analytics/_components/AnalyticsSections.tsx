'use client';

import Link from 'next/link';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import { LineChart, Donut, HeatGrid, BarList, statusColor, CHART } from '@/components/charts';
import {
  FLEET_DASHBOARD_HREF, hasHeat, hasTrend, jobStatusItems, jobTypeItems, type AnalyticsData,
} from '../_lib/analytics';
import { groupVehicleTypes } from '@/lib/format/vehicleType';

const barColor = () => CHART.primary;

function ChartCard({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="card min-w-0 p-5" aria-labelledby={id}>
      <h2 id={id} className="section-title">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function BusinessKpis({ data }: { data: AnalyticsData }) {
  return (
    <StatStrip
      hideWhenAllZero={false}
      items={[
        { label: 'GBCR customers', value: data.totalCustomers, sub: 'Active agreements' },
        { label: 'Dispatch jobs', value: data.totalJobs, sub: 'All time' },
        { label: 'Detailing jobs', value: data.totalDetailingJobs, sub: 'Daily planner' },
      ]}
    />
  );
}

export function FleetLinkLine() {
  return (
    <p className="flex flex-wrap items-center gap-x-2 rounded-xl border border-[var(--color-warm-border)] bg-white px-4 py-3 text-sm text-neutral-700">
      <span>Fleet status lives on the Fleet dashboard</span>
      <Link
        href={FLEET_DASHBOARD_HREF}
        className="rounded font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        Open Fleet →
      </Link>
    </p>
  );
}

export function JobsTrendCard({ points }: { points: AnalyticsData['jobsTrend'] }) {
  return (
    <ChartCard id="analytics-trend" title="Jobs created, last 30 days">
      {hasTrend(points)
        ? <LineChart points={points} fill viewWidth={900} />
        : <EmptyState compact bare title="No daily job trend yet" description="The analytics service doesn't report jobs per day" />}
    </ChartCard>
  );
}

export function JobsByStatusCard({ rows }: { rows: AnalyticsData['jobsByStatus'] }) {
  const { items, rawByLabel } = jobStatusItems(rows);
  return (
    <ChartCard id="analytics-status" title="Jobs by status">
      {items.length > 0
        ? <Donut items={items} centerLabel="Total" colorFn={(l) => statusColor(rawByLabel.get(l) ?? l)} />
        : <EmptyState compact bare title="No jobs recorded" />}
    </ChartCard>
  );
}

export function JobsByHourCard({ matrix }: { matrix: AnalyticsData['jobsByHour'] }) {
  return (
    <ChartCard id="analytics-hour" title="Jobs by day and hour">
      {hasHeat(matrix)
        ? <HeatGrid matrix={matrix} />
        : <EmptyState compact bare title="No hourly job data yet" description="The analytics service doesn't report jobs by hour" />}
    </ChartCard>
  );
}

export function VehiclesByTypeCard({ rows }: { rows: AnalyticsData['vehiclesByType'] }) {
  const items = groupVehicleTypes(rows);
  return (
    <ChartCard id="analytics-vehicle-type" title="Vehicles by type">
      {items.length > 0
        ? <BarList items={items} colorFn={barColor} />
        : <EmptyState compact bare title="No vehicle types recorded" />}
    </ChartCard>
  );
}

export function JobsByTypeCard({ rows }: { rows: AnalyticsData['jobsByType'] }) {
  const items = jobTypeItems(rows);
  return (
    <ChartCard id="analytics-job-type" title="Jobs by type">
      {items.length > 0
        ? <BarList items={items} colorFn={barColor} />
        : <EmptyState compact bare title="No dispatch jobs recorded" description="Jobs by type counts rows in the dispatch jobs table" />}
    </ChartCard>
  );
}
