'use client';

import type React from 'react';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the dashboard's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import { CHART, CAT_PALETTE, seriesColor } from '@/components/charts/chart-tokens';
import ChartLegend from '@/components/charts/ChartLegend';
import ChartTooltip from '@/components/charts/ChartTooltip';
import { CHART_CURSOR } from '@/components/charts/theme';
import { statusLabel } from '@/lib/status/statusTone';
import { axisLabel, chartSummaries, replacementPoolStats } from './fleetDashboard.helpers';
import { SectionTitle } from './FleetDashboardParts';
import type { DashboardData } from './types';

// Fleet statuses that carry a reserved semantic meaning take the shared chart
// status tokens; the rest draw from CAT_PALETTE so every slice stays
// distinguishable on the cream surface without inventing new hues.
const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: CHART.emerald,
  REPLACEMENT: CHART.amber,
  WORKSHOP: CHART.red,
  SHORT_TERM: CHART.sky,
  PENDING_CLOSE: CHART.orange,
  PENDING_QC: CAT_PALETTE[3],
  DECOMMISSIONED: CHART.neutral,
  RESERVED: CAT_PALETTE[4],
};

const TICK = { fontSize: 12, fill: CHART.text };
const CELL = 'p-3 sm:p-4';
const MODEL_SERIES = [{ key: 'count', label: 'Vehicles', color: CHART.charcoal }];

type Charts = DashboardData['charts'];

const SLICE_SERIES = [{ key: 'value', label: 'Vehicles', color: CHART.charcoal }];

type DonutTipProps = Omit<React.ComponentProps<typeof ChartTooltip>, 'series'>;

/** Pie slices carry their status in the row, not the recharts `label` — pass it as the heading. */
function SliceTooltip(props: DonutTipProps) {
  const name = props.payload?.[0]?.payload?.name;
  return <ChartTooltip {...props} series={SLICE_SERIES} label={name == null ? undefined : String(name)} labelFormat={statusLabel} showTotal={false} />;
}

/** Donut with a legend underneath — labels never clip at the card edge. */
function StatusDonut({ data, summary }: { data: Charts['statusDistribution']; summary: string }) {
  const slices = data.map((entry, i) => ({ key: entry.name, label: statusLabel(entry.name), color: STATUS_COLORS[entry.name] || seriesColor(i) }));
  const counts = Object.fromEntries(data.map((entry) => [entry.name, `(${entry.value})`]));
  return (
    <div className={CELL}>
      <h3 className="mb-3 text-sm font-semibold text-ink">Vehicle status</h3>
      {data.length === 0 ? <EmptyState compact bare title="No status data" /> : (
        <figure role="img" aria-label={summary}>
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={85} paddingAngle={2} label={false} labelLine={false}>
                {slices.map((slice) => <Cell key={slice.key} fill={slice.color} />)}
              </Pie>
              <Tooltip content={<SliceTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <ChartLegend series={slices} values={counts} className="mt-2 text-ink" />
        </figure>
      )}
    </div>
  );
}

/** Horizontal bars with a wide label column so model names stay readable. */
function TopModels({ data, summary }: { data: Charts['topModels']; summary: string }) {
  return (
    <div className={CELL}>
      <h3 className="mb-3 text-sm font-semibold text-ink">Top 10 vehicle models</h3>
      {data.length === 0 ? <EmptyState compact bare title="No model data" /> : (
        <figure role="img" aria-label={summary}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 4 }}>
              <XAxis type="number" tick={TICK} allowDecimals={false} />
              <YAxis type="category" dataKey="name" tick={TICK} width={220} interval={0} tickFormatter={(n: string) => axisLabel(String(n))} />
              <Tooltip cursor={CHART_CURSOR} content={<ChartTooltip series={MODEL_SERIES} />} />
              <Bar dataKey="count" name="Vehicles" fill={CHART.charcoal} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </figure>
      )}
    </div>
  );
}

/** Replacement pool as two figures plus the per-status split (days and counts never share an axis). */
function ReplacementPool({ pool }: { pool: Charts['replacementPool'] }) {
  const { vehiclesOut, avgDaysOut } = replacementPoolStats(pool);
  return (
    <div className={`${CELL} space-y-3`}>
      <h3 className="text-sm font-semibold text-ink">Replacement pool</h3>
      {pool.length === 0 ? <EmptyState compact bare title="No vehicles currently out" /> : (
        <>
          <StatStrip
            hideWhenAllZero={false}
            items={[
              { label: 'Vehicles out', value: vehiclesOut },
              { label: 'Avg days out', value: avgDaysOut },
            ]}
          />
          <ul className="divide-y divide-neutral-100 text-sm">
            {pool.map((p) => (
              <li key={p.status} className="flex items-center justify-between gap-3 py-1.5">
                <span className="truncate text-neutral-700">{statusLabel(String(p.status))}</span>
                <span className="whitespace-nowrap tabular-nums text-neutral-500">{p.count} · {p.avgDaysOut} d avg</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ── Fleet composition ── */
export default function FleetCompositionSection({ charts }: { charts: Charts }) {
  const { statusSummary, topModelsSummary } = chartSummaries(charts);
  return (
    <section className="fleet-dash-section">
      <SectionTitle title="Fleet breakdown" />
      <div className="fleet-split fleet-split-121">
        <StatusDonut data={charts.statusDistribution} summary={statusSummary} />
        <TopModels data={charts.topModels} summary={topModelsSummary} />
        <ReplacementPool pool={charts.replacementPool} />
      </div>
    </section>
  );
}
