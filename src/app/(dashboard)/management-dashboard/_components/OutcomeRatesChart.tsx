'use client';

// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the primary above-the-fold content of this band; lazy loading would only add a skeleton flash
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import EmptyState from '@/components/ui/EmptyState';
import { CHART, CHART_GRID_STROKE, CHART_LINE_TYPE, CHART_MARGIN, CHART_TICK, ChartLegend, ChartTooltip } from '@/components/charts';
import type { JobsBucket } from '@/lib/managementDashboard/types';
import { hasRates, overviewRows, ratesAria } from '../_lib/dailyJobs.helpers';
import { pct } from '../_lib/format';
import { outcomeDetails } from '../_lib/tooltipDetails';

const LINES = [
  { key: 'completionPct', label: 'Jobs closed %', color: CHART.emerald },
  { key: 'cancelledPct', label: 'Cancelled %', color: CHART.neutral },
  { key: 'failedPct', label: 'Failed %', color: CHART.red },
] as const;

const tickPct = (value: number) => `${value}%`;
const readPct = (value: number) => pct(value);

/** Completion, cancelled and failed rates per period on a 0–100 % axis. */
export default function OutcomeRatesChart({ buckets }: { buckets: JobsBucket[] }) {
  if (!hasRates(buckets)) return <EmptyState compact bare title="No jobs in this window" description="Rates appear once jobs are created" />;

  return (
    <figure role="img" aria-label={ratesAria(buckets)} className="text-neutral-500">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={overviewRows(buckets)} margin={CHART_MARGIN}>
          <CartesianGrid vertical={false} stroke={CHART_GRID_STROKE} />
          <XAxis dataKey="label" tick={CHART_TICK} tickLine={false} axisLine={{ stroke: CHART_GRID_STROKE }} interval="preserveStartEnd" minTickGap={4} />
          <YAxis domain={[0, 100]} tickFormatter={tickPct} tick={CHART_TICK} tickLine={false} axisLine={false} allowDecimals={false} width={44} />
          <Tooltip content={<ChartTooltip series={LINES} format={readPct} showTotal={false} details={outcomeDetails} />} />
          {LINES.map((line) => (
            <Line key={line.key} type={CHART_LINE_TYPE} connectNulls={false} dataKey={line.key} name={line.label} stroke={line.color} strokeWidth={2} dot={{ r: 2, strokeWidth: 0, fill: line.color }} activeDot={{ r: 4 }} />
          ))}
        </LineChart>
      </ResponsiveContainer>
      <ChartLegend series={LINES} />
    </figure>
  );
}
