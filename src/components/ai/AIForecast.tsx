'use client';

import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the forecast view's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Area, AreaChart } from 'recharts';
import { SkeletonChart } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CHART, CAT_PALETTE } from '@/components/charts/chart-tokens';
import ChartLegend from '@/components/charts/ChartLegend';
import ChartTooltip from '@/components/charts/ChartTooltip';
import { CHART_GRID_STROKE, CHART_LINE_TYPE, CHART_MARGIN, CHART_TICK, type ChartSeries } from '@/components/charts/theme';
import { fmtMonth } from '@/lib/format/date';
import { type ForecastData, type ForecastPoint, buildForecastSeries, fetchAiJson, forecastSummary } from './aiInsights';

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
  children: React.ReactElement;
}

function ChartCard({ title, summary, series, children }: ChartCardProps) {
  const id = useId();
  return (
    <section className="card p-5">
      <h2 id={`${id}-h`} className="section-title mb-4">{title}</h2>
      <span id={`${id}-s`} className="sr-only">{summary}</span>
      <figure role="img" aria-labelledby={`${id}-h ${id}-s`}>
        <ResponsiveContainer width="100%" height={320}>{children}</ResponsiveContainer>
        <ChartLegend series={series} />
      </figure>
    </section>
  );
}

function WorkOrderChart({ points }: { points: ForecastPoint[] }) {
  return (
    <AreaChart data={points} margin={CHART_MARGIN}>
      <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
      <XAxis dataKey="month" tick={CHART_TICK} tickLine={false} tickFormatter={monthLabel} />
      <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={false} />
      <Tooltip content={<ChartTooltip series={WO_SERIES} labelFormat={monthLabel} showTotal={false} />} />
      <Area type={CHART_LINE_TYPE} dataKey="upper" stroke="none" fill={`${ACTUAL_WO}20`} name="Upper bound" legendType="none" />
      <Area type={CHART_LINE_TYPE} dataKey="lower" stroke="none" fill="#ffffff" name="Lower bound" legendType="none" />
      <Line type={CHART_LINE_TYPE} dataKey="actual" stroke={ACTUAL_WO} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
      <Line type={CHART_LINE_TYPE} dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
    </AreaChart>
  );
}

function HireChart({ points }: { points: ForecastPoint[] }) {
  return (
    <LineChart data={points} margin={CHART_MARGIN}>
      <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
      <XAxis dataKey="month" tick={CHART_TICK} tickLine={false} tickFormatter={monthLabel} />
      <YAxis tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={false} />
      <Tooltip content={<ChartTooltip series={HIRE_SERIES} labelFormat={monthLabel} showTotal={false} />} />
      <Line type={CHART_LINE_TYPE} dataKey="actual" stroke={ACTUAL_HIRE} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
      <Line type={CHART_LINE_TYPE} dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
    </LineChart>
  );
}

function ForecastCharts({ data }: { data: ForecastData }) {
  const { historical: h, forecast: f } = data;
  const woPoints = buildForecastSeries(h.woMonths, h.woCounts, f.months, f.workOrders);
  const hirePoints = buildForecastSeries(h.hireMonths, h.hireCounts, f.months, f.hires);
  return (
    <div className="space-y-5">
      <ChartCard title="Work order demand forecast (6 months)" summary={forecastSummary('Work order demand', f.workOrders.forecast, f.months, monthLabel)} series={WO_SERIES}>
        <WorkOrderChart points={woPoints} />
      </ChartCard>
      <ChartCard title="Hire demand forecast (6 months)" summary={forecastSummary('Hire demand', f.hires.forecast, f.months, monthLabel)} series={HIRE_SERIES}>
        <HireChart points={hirePoints} />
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
    return <EmptyState title="No forecast data available" description="There isn't enough history to project demand yet." />;
  }
  return <ForecastCharts data={data} />;
}
