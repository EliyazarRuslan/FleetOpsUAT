'use client';

import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the forecast view's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Area, AreaChart } from 'recharts';
import { SkeletonChart } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CHART, CAT_PALETTE } from '@/components/charts/chart-tokens';
import { fmtMonth } from '@/lib/format/date';
import { type ForecastData, type ForecastPoint, buildForecastSeries, fetchAiJson, forecastSummary } from './aiInsights';

// Series colors come off the shared chart palette: measured history takes a
// CAT_PALETTE slot, projections take brand gold so the dashed forecast line
// reads as the same "projected" series on both charts.
const ACTUAL_WO = CAT_PALETTE[1];
const ACTUAL_HIRE = CHART.emerald;
const FORECAST = CHART.primary;
const TICK = { fontSize: 12 };
const monthLabel = (m: string) => fmtMonth(m, m);

interface ChartCardProps {
  title: string;
  summary: string;
  children: React.ReactElement;
}

function ChartCard({ title, summary, children }: ChartCardProps) {
  const id = useId();
  return (
    <section className="card p-5">
      <h2 id={`${id}-h`} className="section-title mb-4">{title}</h2>
      <span id={`${id}-s`} className="sr-only">{summary}</span>
      <figure role="img" aria-labelledby={`${id}-h ${id}-s`}>
        <ResponsiveContainer width="100%" height={320}>{children}</ResponsiveContainer>
      </figure>
    </section>
  );
}

function WorkOrderChart({ points }: { points: ForecastPoint[] }) {
  return (
    <AreaChart data={points}>
      <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
      <XAxis dataKey="month" tick={TICK} tickFormatter={monthLabel} />
      <YAxis tick={TICK} />
      <Tooltip labelFormatter={(m) => monthLabel(String(m))} />
      <Legend />
      <Area type="monotone" dataKey="upper" stroke="none" fill={`${ACTUAL_WO}20`} name="Upper bound" />
      <Area type="monotone" dataKey="lower" stroke="none" fill="#ffffff" name="Lower bound" />
      <Line type="monotone" dataKey="actual" stroke={ACTUAL_WO} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
      <Line type="monotone" dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
    </AreaChart>
  );
}

function HireChart({ points }: { points: ForecastPoint[] }) {
  return (
    <LineChart data={points}>
      <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
      <XAxis dataKey="month" tick={TICK} tickFormatter={monthLabel} />
      <YAxis tick={TICK} />
      <Tooltip labelFormatter={(m) => monthLabel(String(m))} />
      <Legend />
      <Line type="monotone" dataKey="actual" stroke={ACTUAL_HIRE} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
      <Line type="monotone" dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
    </LineChart>
  );
}

function ForecastCharts({ data }: { data: ForecastData }) {
  const { historical: h, forecast: f } = data;
  const woPoints = buildForecastSeries(h.woMonths, h.woCounts, f.months, f.workOrders);
  const hirePoints = buildForecastSeries(h.hireMonths, h.hireCounts, f.months, f.hires);
  return (
    <div className="space-y-5">
      <ChartCard title="Work order demand forecast (6 months)" summary={forecastSummary('Work order demand', f.workOrders.forecast, f.months, monthLabel)}>
        <WorkOrderChart points={woPoints} />
      </ChartCard>
      <ChartCard title="Hire demand forecast (6 months)" summary={forecastSummary('Hire demand', f.hires.forecast, f.months, monthLabel)}>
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
