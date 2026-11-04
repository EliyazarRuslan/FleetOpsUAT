'use client';

import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the forecast view's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import { ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Area } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { SkeletonChart } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CHART, CAT_PALETTE } from '@/components/charts/chart-tokens';
import ChartEmpty from '@/components/charts/ChartEmpty';
import ChartLegend from '@/components/charts/ChartLegend';
import ChartTooltip from '@/components/charts/ChartTooltip';
import { CHART_GRID_STROKE, CHART_LINE_TYPE, CHART_MARGIN, CHART_TICK, integerAxis, type ChartSeries } from '@/components/charts/theme';
import { fmtMonth } from '@/lib/format/date';
import {
  type ForecastData, type ForecastPoint, buildForecastSeries, fetchAiJson, forecastEmptyReason, forecastPeak, forecastSummary,
} from './aiInsights';

// Series colors come off the shared chart palette: measured history takes a
// CAT_PALETTE slot, projections take brand gold so the dashed forecast line
// reads as the same "projected" series on both charts.
const ACTUAL_WO = CAT_PALETTE[1];
const ACTUAL_HIRE = CHART.emerald;
const FORECAST = CHART.primary;
const monthLabel = (m: string) => fmtMonth(m, m);

// Actual and forecast never overlap in a month, so the tooltip shows no total.
const WO_SERIES: ChartSeries[] = [
  { key: 'actual', label: 'Actual', color: ACTUAL_WO },
  { key: 'forecast', label: 'Forecast', color: FORECAST },
];
const HIRE_SERIES: ChartSeries[] = [
  { key: 'actual', label: 'Actual', color: ACTUAL_HIRE },
  { key: 'forecast', label: 'Forecast', color: FORECAST },
];

interface ChartCardProps {
  title: string;
  summary: string;
  series: ChartSeries[];
  /** Why there is nothing to draw; when set the card shows it instead of the chart. */
  emptyReason: string | null;
  children: React.ReactElement;
}

const CHART_HEIGHT = 320;

function ChartCard({ title, summary, series, emptyReason, children }: ChartCardProps) {
  const id = useId();
  return (
    <section className="card p-5" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="section-title mb-4">{title}</h2>
      {emptyReason ? (
        <ChartEmpty height={CHART_HEIGHT} description={emptyReason} />
      ) : (
        <>
          <span id={`${id}-s`} className="sr-only">{summary}</span>
          <figure role="img" aria-labelledby={`${id}-h ${id}-s`}>
            <ResponsiveContainer width="100%" height={CHART_HEIGHT}>{children}</ResponsiveContainer>
            <ChartLegend series={series} />
          </figure>
        </>
      )}
    </section>
  );
}

/** Lower–upper confidence band as one range area (no white mask over the grid). */
const band = (p: ForecastPoint) => (p.lower == null || p.upper == null ? null : [p.lower, p.upper]);

function ForecastChart({ points, series, color }: { points: ForecastPoint[]; series: ChartSeries[]; color: string }) {
  const axis = integerAxis(forecastPeak(points));
  return (
    <ComposedChart data={points} margin={CHART_MARGIN}>
      <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
      <XAxis dataKey="month" tick={CHART_TICK} tickLine={false} tickFormatter={monthLabel} />
      <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={false} domain={[0, axis.max]} ticks={axis.ticks} />
      <Tooltip content={<ChartTooltip series={series} labelFormat={monthLabel} showTotal={false} />} />
      <Area type={CHART_LINE_TYPE} dataKey={band} stroke="none" fill={color} fillOpacity={0.12} name="Forecast range" legendType="none" isAnimationActive={false} />
      <Line type={CHART_LINE_TYPE} dataKey="actual" stroke={color} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
      <Line type={CHART_LINE_TYPE} dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
    </ComposedChart>
  );
}

function ForecastCharts({ data }: { data: ForecastData }) {
  const { historical: h, forecast: f } = data;
  const woPoints = buildForecastSeries(h.woMonths, h.woCounts, f.months, f.workOrders);
  const hirePoints = buildForecastSeries(h.hireMonths, h.hireCounts, f.months, f.hires);
  return (
    <div className="space-y-5">
      <ChartCard
        title="Work order demand forecast (6 months)"
        summary={forecastSummary('Work order demand', f.workOrders.forecast, f.months, monthLabel)}
        series={WO_SERIES}
        emptyReason={forecastEmptyReason(woPoints, 'work orders')}
      >
        <ForecastChart points={woPoints} series={WO_SERIES} color={ACTUAL_WO} />
      </ChartCard>
      <ChartCard
        title="Hire demand forecast (6 months)"
        summary={forecastSummary('Hire demand', f.hires.forecast, f.months, monthLabel)}
        series={HIRE_SERIES}
        emptyReason={forecastEmptyReason(hirePoints, 'hires')}
      >
        <ForecastChart points={hirePoints} series={HIRE_SERIES} color={ACTUAL_HIRE} />
      </ChartCard>
    </div>
  );
}

export default function AIForecast() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['ai', 'forecast'],
    queryFn: () => fetchAiJson<ForecastData | null>('/api/ai/forecast'),
  });

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load forecast"
        description="The forecast service returned an error. Check your connection and try again."
        action={<Button variant="command" onClick={() => void refetch()}>Retry</Button>}
      />
    );
  }
  if (isPending) return <SkeletonChart />;
  if (!data?.historical || !data.forecast) {
    return <EmptyState title="No forecast data available" description="The forecast service sent no history, so there is nothing to project demand from yet." />;
  }
  return <ForecastCharts data={data} />;
}
