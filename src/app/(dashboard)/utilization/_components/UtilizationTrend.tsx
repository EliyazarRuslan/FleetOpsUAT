'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is primary chart content; lazy loading would just delay above-the-fold render with a skeleton flash
import {
  CartesianGrid, LineChart, Line, XAxis, YAxis, Tooltip,
} from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { CHART } from '@/components/charts/chart-tokens';
import ChartLegend from '@/components/charts/ChartLegend';
import ChartTooltip from '@/components/charts/ChartTooltip';
import { CHART_GRID_STROKE, CHART_LINE_TYPE, CHART_MARGIN, CHART_TICK, fillDailyGaps } from '@/components/charts/theme';
import EmptyState from '@/components/ui/EmptyState';
import { fmtDate } from '@/lib/format/date';

export interface TrendPoint {
  date: string;
  mxRate: number;
  combinedRate: number;
}

// Two rates on one axis — they don't add up, so the tooltip shows no total.
const SERIES = [
  { key: 'mxRate', label: 'MX only', color: CHART.neutral },
  { key: 'combinedRate', label: 'Combined (MX + FleetOps)', color: CHART.primary },
] as const;

const tickDate = (d: string) => fmtDate(d, d);
const tickPct = (v: number) => `${v}%`;

/**
 * MX-only vs combined utilization rate over time. Two series on ONE percent
 * axis (same unit), fixed 0-100 domain so day-to-day movement reads honestly.
 * A day without a snapshot is a gap in the line, never a drop to 0 %.
 */
export default function UtilizationTrend({ points, height = 240 }: { points: TrendPoint[]; height?: number }) {
  if (points.length === 0) {
    return <EmptyState compact bare title="No snapshots yet" description="The first point appears after the nightly 23:50 snapshot." />;
  }

  return (
    <figure className="text-neutral-600" role="img" aria-label="Utilization rate trend: MX only versus combined with FleetOps replacements">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={fillDailyGaps(points, 'date', ['mxRate', 'combinedRate'])} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
          <XAxis dataKey="date" tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART_GRID_STROKE }} minTickGap={32} tickFormatter={tickDate} />
          <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} domain={[0, 100]} allowDecimals={false} tickFormatter={tickPct} width={44} />
          <Tooltip content={<ChartTooltip series={SERIES} format={tickPct} labelFormat={tickDate} showTotal={false} />} />
          {SERIES.map((s) => (
            <Line key={s.key} type={CHART_LINE_TYPE} connectNulls={false} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <ChartLegend series={SERIES} />
    </figure>
  );
}
