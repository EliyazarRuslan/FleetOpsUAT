'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band
import { Bar, CartesianGrid, ComposedChart, LabelList, Line, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import EmptyState from '@/components/ui/EmptyState';
import { CHART, CHART_CURSOR, CHART_GRID_STROKE, CHART_LINE_TYPE, CHART_MARGIN, CHART_TICK, ChartLegend, ChartTooltip, hasChartData } from '@/components/charts';
import type { ManpowerPoint } from '@/lib/managementDashboard/types';
import { manpowerDetails } from '../_lib/tooltipDetails';

// Two units (people and jobs per person), so the tooltip carries no total.
const SERIES = [
  { key: 'activeCce', label: 'Active CCE', color: CHART.sky },
  { key: 'avgPerCce', label: 'Jobs per CCE', color: CHART.primaryLight },
] as const;

/** A period with nobody active has no per-head rate — null draws a gap, not 0. */
function chartRows(points: readonly ManpowerPoint[]) {
  return points.map((point) => ({ ...point, avgPerCce: point.activeCce > 0 ? point.avgPerCce : null }));
}

const countLabel = (value: React.ReactNode) => (Number(value) ? String(value) : '');
const avgLabel = (value: React.ReactNode) => {
  const n = Number(value);
  return n ? n.toFixed(1) : '';
};

/** Spoken summary so the figure says something useful. */
function ariaFor(points: readonly ManpowerPoint[]): string {
  if (!hasChartData(points, ['activeCce', 'jobs'])) return 'Manpower versus productivity: no data';
  const peak = points.reduce((best, point) => (point.jobs > best.jobs ? point : best), points[0]);
  const avg = points.reduce((total, point) => total + point.avgPerCce, 0) / points.length;
  return `Manpower versus productivity across ${points.length} periods; busiest ${peak.label} with ${peak.activeCce} CCE raising ${peak.jobs} jobs; mean ${avg.toFixed(1)} jobs per active CCE.`;
}

/**
 * Active headcount as bars against jobs-per-head as a line — the question is
 * always "did output move because more people worked, or because the same
 * people did more?".
 */
export default function ManpowerChart({ points }: { points: ManpowerPoint[] }) {
  const dense = points.length > 12;

  if (!hasChartData(points, ['activeCce', 'jobs'])) return <EmptyState compact bare title="No activity in this window" />;

  return (
    <figure role="img" aria-label={ariaFor(points)} className="text-neutral-500">
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={chartRows(points)} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
          <XAxis dataKey="label" tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART_GRID_STROKE }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis yAxisId="people" tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={false} width={32} />
          <YAxis yAxisId="avg" orientation="right" tick={CHART_TICK} tickLine={false} axisLine={false} width={36} />
          <Tooltip cursor={CHART_CURSOR} content={<ChartTooltip series={SERIES} showTotal={false} details={manpowerDetails} />} />
          <Bar yAxisId="people" dataKey="activeCce" name="Active CCE" fill={CHART.sky} maxBarSize={40} radius={[4, 4, 0, 0]}>
            <LabelList dataKey="activeCce" position="top" fontSize={12} fontWeight={600} fill="currentColor" formatter={countLabel} />
          </Bar>
          <Line yAxisId="avg" type={CHART_LINE_TYPE} connectNulls={false} dataKey="avgPerCce" name="Jobs per CCE" stroke={CHART.primaryLight} strokeWidth={2.5} dot={{ r: 2, strokeWidth: 0, fill: CHART.primaryLight }} activeDot={{ r: 4 }}>
            {!dense && <LabelList dataKey="avgPerCce" position="top" fontSize={12} fontWeight={600} fill={CHART.primary} formatter={avgLabel} />}
          </Line>
        </ComposedChart>
      </ResponsiveContainer>
      <ChartLegend series={SERIES} />
    </figure>
  );
}
